// tome-lines — projection, lean threshold, pick log, and closing-line grading
// for WNBA, NBA, and NFL. Informational tooling for Tome Collective previews and recaps.
//
// Endpoints
//   GET  /health
//   GET  /api/lines/ratings?league=wnba[&asof=YYYY-MM-DD]
//   GET  /api/lines/projection?league=wnba&date=YYYY-MM-DD
//        optional: &adjust=IND:-3,WAS:+1   (manual points adjustments; + helps that team, and replaces its automatic injury adjustment)
//        NBA_INJURIES = off | shadow | on: each game carries `injuries` (who is out, what he moves); only "on" changes the number
//        optional: &lines=<urlencoded JSON> [{"game_id":123,"spread_home":-6.5,"total":177.5}]
//   POST /api/lines/pick        (admin)  body: {league, game_id, side?: "HOME"|"AWAY", spread_home_at_pick, total_at_pick, total_side?: "OVER"|"UNDER", side_tier?, total_tier?, access?: "free"|"intel", note?, source_post_id?, date?, home?, away?, home_nick?, away_nick?, postseason?}
//   POST /api/lines/close       (admin)  body: {league, game_id, spread_home_close, total_close}
//   GET  /api/lines/record?league=wnba[&from=YYYY-MM-DD][&to=]   graded ledger (one row per market) + cuts over the window
//   GET  /api/lines/record/summary[?asof=YYYY-MM-DD][&league=][&slate=YYYY-MM-DD]   every published cut: segments, season-to-date, slate, chapters, tiers
//   POST /api/lines/pick/delete (admin)  body: {league, game_id}  -- remove a duplicate or test card
//   POST /api/lines/void        (admin)  body: {league, game_id, reason?, undo?}  -- postponed / no closing number / withdrawn
//   GET  /api/lines/market?league=wnba&date=YYYY-MM-DD      open/current lines, public %, finals (sportsbookreview, cached in KV)
//   GET  /api/lines/trends?league=wnba&date=YYYY-MM-DD&n=10 last-N ATS and O/U per team against the closing number
//   POST /api/lines/market/backfill?league=wnba&from=&to=   (admin) cache up to 20 past market days per call
//   POST /api/lines/market/refresh[?days=10]   (admin) re-pull recent market days that carry a card and are not yet all final (also runs hourly)
//   POST /api/lines/ingest[?hours=48]   (admin) read published previews from Beehiiv and log any card not yet on the ledger
//   GET  /api/lines/ingest/status       last ingest run: posts read, cards logged, cards that did not parse (metadata only)
//
// Ingest (the automated half of logging): an hourly cron lists posts published in the last 48 hours, keeps the ones whose
// web content carries THE CARD blocks, parses each "Lean TEAM number (Tier) · Over/Under number (Tier)" line, places the game
// on a date from the cached sportsbookreview page, and logs it with access free|intel by whether the card appears in the
// free web content. A card already on the ledger (same date, teams) is never overwritten: the printed lean at publish
// time is the one that gets graded. Needs secrets BEEHIIV_API_KEY and BEEHIIV_PUBLICATION_ID (same values as tome-proxy).
//
// Conventions: spreads are quoted for the HOME team (home -6.5 means home favored by 6.5).
// Every game gets a pick. Confidence comes from |projection - market| against the league's edge threshold:
//   STRONG  |edge| >= 2 x threshold      LEAN  |edge| >= threshold      COIN FLIP  below it
// The 2026 WNBA backtest (122 games, Jul 28 - Sep 27) is in backtest-2026-wnba.md: read it before trusting a tier.

import { teamAdjustment, addBoxScores, injuryProblem, newTeam } from "./injuries.js";

const BDL = "https://api.balldontlie.io";
const LEAGUE = {
  wnba: { base: `${BDL}/wnba/v1`, season: (d) => d.getUTCFullYear(), gamesPerSeason: 44 },
  nba:  { base: `${BDL}/v1`,      season: (d) => (d.getUTCMonth() >= 9 ? d.getUTCFullYear() : d.getUTCFullYear() - 1), gamesPerSeason: 82 },
  nfl:  { base: `${BDL}/nfl/v1`,  season: (d) => (d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1), gamesPerSeason: 17 },
};
// Fallback league-average points per team per game. Used only until a season has games; after that the
// recency-weighted league average from the actual results is used (a stale constant here put every WNBA
// total 13 points high in the 2026 backtest).
const LEAGUE_AVG_PTS = { wnba: 87, nba: 114, nfl: 22 };
// Regular-season games needed before the rating is trusted at full weight (shrinkage). Defaults;
// <LEAGUE>_PRIOR_GAMES in wrangler.toml overrides.
const PRIOR_GAMES = { wnba: 8, nba: 10, nfl: 6 };

function num(v, d) { const n = parseFloat(v); return Number.isFinite(n) ? n : d; }
function cfg(env, league) {
  const L = league.toUpperCase();
  return {
    hca: num(env[`${L}_HCA`], 2),
    halfLife: num(env[`${L}_HALF_LIFE`], 10),          // days (weeks for the NFL); 0 turns recency weighting off
    priorGames: num(env[`${L}_PRIOR_GAMES`], PRIOR_GAMES[league]),
    marginCap: num(env[`${L}_MARGIN_CAP`], 0),         // points; 0 = no cap on a single game's margin
    sideEdge: num(env[`${L}_SIDE_EDGE`], 2.5),
    totalEdge: num(env[`${L}_TOTAL_EDGE`], 4),
    playoffWeight: num(env.PLAYOFF_GAME_WEIGHT, 1.5),
    playoffTotalAdj: num(env[`PLAYOFF_TOTAL_ADJ_${L}`], 0),
    injuries: ["shadow", "on"].includes(env[`${L}_INJURIES`]) ? env[`${L}_INJURIES`] : "off", // shadow = worked out and shown, not used
  };
}
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token" } });
}
function isAdmin(request, env) {
  const t = request.headers.get("X-Admin-Token") || new URL(request.url).searchParams.get("adminToken");
  return !!env.TOME_ADMIN_TOKEN && t === env.TOME_ADMIN_TOKEN;
}

// ---------- BALLDONTLIE ----------
async function bdl(env, league, path, params = {}) {
  const url = new URL(`${LEAGUE[league].base}/${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(`${k}[]`, x));
    else if (v != null) url.searchParams.set(k, v);
  }
  const out = [];
  let cursor;
  for (let page = 0; page < 40; page++) {
    if (cursor) url.searchParams.set("cursor", cursor);
    url.searchParams.set("per_page", "100");
    const res = await fetch(url, { headers: { Authorization: env.BALLDONTLIE_API_KEY } });
    if (!res.ok) throw new Error(`BALLDONTLIE ${res.status} on ${path}`);
    const body = await res.json();
    out.push(...(body.data || []));
    cursor = body.meta?.next_cursor;
    if (!cursor) break;
  }
  return out;
}
function abbr(team) { return team?.abbreviation || team?.abbr || String(team?.id); }
// BALLDONTLIE stamps games in UTC; a night game in the US lands on the next UTC day. Use the Eastern date when a time is present.
function gameDate(g) { const s = String(g.datetime || g.date || ""); return s.includes("T") ? etDate(s) : s.slice(0, 10); }
// Score fields differ by league on BALLDONTLIE: NBA/NFL use home_team_score/visitor_team_score, WNBA uses home_score/away_score.
function hScore(g) { return g.home_team_score ?? g.home_score ?? null; }
function vScore(g) { return g.visitor_team_score ?? g.away_score ?? null; }
function isFinal(g) {
  const s = String(g.status_state || g.status || "").toLowerCase();
  if (s === "post" || s === "final" || s.startsWith("final")) return true;
  return hScore(g) > 0 && vScore(g) > 0 && (g.period ?? 0) >= 4 && !s.includes("q") && !s.includes("half") && !s.includes("in");
}
function isPostseason(g) { return !!(g.postseason || g.playoffs || /post|playoff/i.test(String(g.season_type || ""))); }
function isExhibition(g, league) {
  if (league !== "wnba") return false;
  const n = `${g.home_team?.full_name || ""} ${g.visitor_team?.full_name || ""}`.toLowerCase();
  return /all-star|team usa|team wnba|team collier|team clark|team stewart|team wilson|select/.test(n);
}

// Season start (month) per league; the NBA season is named for the year it starts in.
const SEASON_START = { wnba: "05-01", nba: "10-01", nfl: "08-25" };
// Finals from season start through asofDate. Date-range only (no seasons[] filter: BALLDONTLIE's WNBA
// endpoint returns nothing when both are combined). Cached in KV for 10 minutes so a burst of calls
// doesn't trip the BALLDONTLIE rate limit.
async function fetchSeasonGames(env, league, asofDate) {
  if (league === "nfl") return nflSeasonFinals(env, asofDate); // NFL comes from sportsbookreview, not BALLDONTLIE
  const key = `games:${league}:${asofDate}`;
  const cached = await env.LINES_KV.get(key, "json");
  if (cached) return cached;
  const d = new Date(asofDate + "T00:00:00Z");
  const season = LEAGUE[league].season(d);
  const games = await bdl(env, league, "games", { start_date: `${season}-${SEASON_START[league]}`, end_date: asofDate });
  const finals = games.filter((g) => isFinal(g) && !isExhibition(g, league) && gameDate(g) <= asofDate);
  if (finals.length) await env.LINES_KV.put(key, JSON.stringify(finals), { expirationTtl: 600 });
  return finals;
}

// ---------- MARKET (sportsbookreview public odds pages) ----------
// Opening and current/closing spreads and totals from eight books, public pick percentages, and final scores.
// Cached in KV: finished days forever, live days for 10 minutes. Used for the card's market row and L10 trends.
const SBR = { wnba: "wnba-basketball", nba: "nba-basketball", nfl: "nfl-football" };
const SBR_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";
const BOOK_ORDER = ["draftkings", "fanduel", "betmgm", "caesars", "bet365", "fanatics", "hardrock", "bet_rivers_co"];
// SBR's NFL page is organised by week (?week=WeekN), not by date. Week 1 starts the Tuesday before kickoff.
const NFL_WEEK1_TUESDAY = "2026-09-08";
function nflWeek(date) { return Math.floor((new Date(date + "T00:00:00Z") - new Date(NFL_WEEK1_TUESDAY + "T00:00:00Z")) / (7 * 864e5)) + 1; }
// Game date in US Eastern terms (kickoffs are never within an hour of midnight ET, so a 5h shift is safe year-round).
function etDate(iso) { return new Date(new Date(iso).getTime() - 5 * 36e5).toISOString().slice(0, 10); }
function nick(name) { return String(name || "").trim().split(/\s+/).pop().toLowerCase(); }
function median(a) { const s = a.filter((x) => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
async function sbrRows(league, date, market, wholeWeek = false) {
  const q = league === "nfl" ? `week=Week${nflWeek(date)}` : `date=${date}`;
  const url = `https://www.sportsbookreview.com/betting-odds/${SBR[league]}/${market === "totals" ? "totals/full-game/" : ""}?${q}`;
  const res = await fetch(url, { headers: { "User-Agent": SBR_UA, Accept: "text/html" } });
  if (!res.ok) throw new Error(`SBR ${res.status} for ${league} ${date} ${market}`);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return [];
  const data = JSON.parse(m[1]);
  const tables = data?.props?.pageProps?.oddsTables || [];
  const rows = tables.flatMap((t) => t?.oddsTableModel?.gameRows || []);
  // NFL: the week page carries Thursday through Monday; keep only the requested date (ET)
  return league === "nfl" && !wholeWeek ? rows.filter((r) => r.gameView?.startDate && etDate(r.gameView.startDate) === date) : rows;
}
function pickBook(views, field) {
  const by = Object.fromEntries(views.filter(Boolean).map((v) => [v.sportsbook, v]));
  for (const b of BOOK_ORDER) if (by[b] && by[b].currentLine?.[field] != null) return { book: b, open: by[b].openingLine?.[field] ?? null, close: by[b].currentLine?.[field] ?? null };
  return { book: "consensus", open: median(views.filter(Boolean).map((v) => v.openingLine?.[field])), close: median(views.filter(Boolean).map((v) => v.currentLine?.[field])) };
}
async function fetchMarket(env, league, date) {
  const key = `market:${league}:${date}`;
  const cached = await env.LINES_KV.get(key, "json");
  if (cached && (cached.all_final || Date.now() - new Date(cached.fetched_at).getTime() < 10 * 60e3)) return cached;
  const now = new Date().toISOString();
  let spreads = [], totals = [], sbrError = null;
  try { [spreads, totals] = await Promise.all([sbrRows(league, date, "spreads"), sbrRows(league, date, "totals")]); }
  catch (e) { sbrError = e; }
  // sportsbookreview answers some reads with a 403, some with an empty page, and some with a game missing (Dec 15 to 25,
  // 2026: whole NBA days with no line). ESPN's scoreboard carries DraftKings' line for every game, so it fills any matchup,
  // DraftKings line or final score the page lacks; a line already saved is kept when neither source has one this time.
  const espnRead = await espnGames(league, `dates=${date.replace(/-/g, "")}`);
  const espn = (espnRead || []).filter((g) => etDate(g.start) === date);
  if (sbrError && !espnRead) {
    if (!cached?.games?.length) throw sbrError;
    return { ...cached, refresh_error: sbrError.message }; // both sources failed: serve the last good read, save nothing
  }
  const games = keepLines(mergeEspn(marketGames(spreads, totals), espn), cached, now);
  // "All final" stops every later read of this day, so ESPN must agree that no listed game is missing or still being played.
  const listed = new Set(games.map(gameKey));
  const espnDone = espn.every((g) => g.settled && (listed.has(gameKey(g)) || g.spread_home.close == null));
  const rec = { league, date, fetched_at: now, all_final: games.length > 0 && games.every((g) => g.settled) && espnDone, games };
  await env.LINES_KV.put(key, JSON.stringify(rec));
  return rec;
}
function marketGames(spreads, totals) {
  const totalsById = Object.fromEntries(totals.map((r) => [r.gameView?.gameId, r]));
  return spreads.map((r) => {
    const gv = r.gameView || {}; const t = totalsById[gv.gameId];
    const sp = pickBook(r.oddsViews || [], "homeSpread"); const tot = pickBook(t?.oddsViews || [], "total");
    const hasScore = gv.homeTeamScore != null && gv.awayTeamScore != null && (gv.homeTeamScore + gv.awayTeamScore) > 0;
    const ageH = gv.startDate ? (Date.now() - new Date(gv.startDate).getTime()) / 36e5 : 0;
    const finished = hasScore && (String(gv.status) === "1" || ageH > 5);
    const settled = finished || ageH > 24; // a day-old game with no score is a postponement or an SBR gap; don't block the cache
    return {
      sbr_id: gv.gameId, start: gv.startDate, home: gv.homeTeam?.fullName, away: gv.awayTeam?.fullName,
      home_nick: nick(gv.homeTeam?.fullName), away_nick: nick(gv.awayTeam?.fullName),
      home_score: gv.homeTeamScore ?? null, away_score: gv.awayTeamScore ?? null, final: finished, settled,
      spread_home: { open: sp.open, close: sp.close, book: sp.book }, total: { open: tot.open, close: tot.close, book: tot.book },
      public: { home_spread_pct: Math.round(gv.consensus?.homeSpreadPickPercent ?? 0) || null, over_pct: Math.round(gv.consensus?.overPickPercent ?? 0) || null },
    };
  });
}

// ---------- NFL FROM SPORTSBOOKREVIEW ----------
// The NFL has no BALLDONTLIE subscription behind it, so its slate, its season results (for the ratings) and its finals (for
// grading) all come from the sportsbookreview week pages the Worker already reads for the line. A finished week is read once
// (two page fetches) and kept in KV for good; the current week is re-read at most every 10 minutes. Reading a week also
// refreshes that week's per-day market records, which feed the L5 trends and grading.
const NFL_WEEK_FETCHES = 4; // uncached weeks read per call; the hourly cron fills a cold cache in a few runs
const NFL_REG_WEEKS = 18;
function nflAbbr(n) { const inv = (nflAbbr.inv ||= Object.fromEntries(Object.entries(NICK.nfl).map(([a, k]) => [k, a]))); return inv[n] || String(n || "").toUpperCase(); }
// A sportsbookreview market row in the shape the rating and grading code reads (BALLDONTLIE's), with the identity id
// ("<ET date>-<away>-<home>") that the ingest and log_picks already use for NFL cards.
function sbrGame(m) {
  const date = etDate(m.start), h = nflAbbr(m.home_nick), v = nflAbbr(m.away_nick);
  return { id: `${date}-${v}-${h}`, date, datetime: m.start, status: m.final ? "Final" : "Scheduled", postseason: nflWeek(date) > NFL_REG_WEEKS,
    home_team: { abbreviation: h, full_name: m.home }, visitor_team: { abbreviation: v, full_name: m.away },
    home_team_score: m.final ? m.home_score : null, visitor_team_score: m.final ? m.away_score : null };
}
async function nflWeekRecord(env, week) {
  const key = `nflweek:${week}`;
  const cached = await env.LINES_KV.get(key, "json");
  if (cached && (cached.all_final || Date.now() - new Date(cached.fetched_at).getTime() < 10 * 60e3)) return { rec: cached, fetched: false };
  // any date inside the week selects the week page
  const anyDate = new Date(new Date(NFL_WEEK1_TUESDAY + "T00:00:00Z").getTime() + ((week - 1) * 7 + 2) * 864e5).toISOString().slice(0, 10);
  // When sportsbookreview refuses the read, start from the week as last saved and let ESPN bring it up to date.
  let base;
  try { base = marketGames(...(await Promise.all([sbrRows("nfl", anyDate, "spreads", true), sbrRows("nfl", anyDate, "totals", true)]))); }
  catch (e) {
    if (!cached?.games?.length) throw e;
    const none = () => ({ open: null, close: null, book: "none" }); // lines come from ESPN, or back from the saved record in keepLines
    base = cached.games.map((g) => ({ ...g, spread_home: none(), total: none() }));
  }
  // ESPN fills any game (or final score) the sportsbookreview week page leaves out, so those results still reach the ratings.
  const post = week > NFL_REG_WEEKS;
  const espn = (await espnGames("nfl", `seasontype=${post ? 3 : 2}&week=${post ? week - NFL_REG_WEEKS : week}&dates=${NFL_WEEK1_TUESDAY.slice(0, 4)}`)) || [];
  const now = new Date().toISOString();
  const games = keepLines(mergeEspn(base, espn), cached, now).filter((g) => g.start);
  const rec = { week, fetched_at: now, all_final: games.length > 0 && games.every((g) => g.settled), games };
  await env.LINES_KV.put(key, JSON.stringify(rec));
  // keep the per-day market records (trends, grading) in step, without overwriting a day that is already all final
  const byDay = {};
  for (const g of games) (byDay[etDate(g.start)] ||= []).push(g);
  for (const [d, list] of Object.entries(byDay)) {
    const old = await env.LINES_KV.get(`market:nfl:${d}`, "json");
    if (old?.all_final) continue;
    await env.LINES_KV.put(`market:nfl:${d}`, JSON.stringify({ league: "nfl", date: d, fetched_at: rec.fetched_at, all_final: list.every((g) => g.settled), games: list }));
  }
  return { rec, fetched: true };
}
// Every NFL final from Week 1 through asofDate. Throws while the week cache is still filling, so the caller records an
// error (and the routines keep "pending") instead of publishing a number built on part of the season.
async function nflSeasonFinals(env, asofDate) {
  const last = Math.min(nflWeek(asofDate), NFL_REG_WEEKS + 4);
  const out = [], noScore = []; let fetches = 0, missing = 0;
  for (let w = 1; w <= last; w++) {
    const cached = await env.LINES_KV.get(`nflweek:${w}`, "json");
    if (!cached?.all_final && fetches >= NFL_WEEK_FETCHES) { missing++; continue; }
    const { rec, fetched } = await nflWeekRecord(env, w);
    if (fetched) fetches++;
    for (const m of rec.games) {
      if (etDate(m.start) > asofDate) continue;
      if (m.final && m.home_score != null && m.away_score != null) out.push(sbrGame(m));
      else if (m.settled) noScore.push(sbrGame(m).id); // over a day old and sportsbookreview shows no score
    }
  }
  if (missing) throw new Error(`NFL season still loading from sportsbookreview: ${last - missing} of ${last} weeks read; the next run continues`);
  Object.defineProperty(out, "noScore", { value: noScore, enumerable: false });
  return out;
}
// ---------- SECOND LINE SOURCE: ESPN SCOREBOARD ----------
// ESPN's public scoreboard carries every game with DraftKings' opening and current spread and total, and the final score.
// It only fills gaps: a matchup sportsbookreview doesn't list, a game where its page has no DraftKings number, or a final
// score it hasn't posted. A game it adds is shaped like a marketGames row (home spread convention, book "draftkings"),
// with no public percentages.
const ESPN_SPORT = { nfl: "football/nfl", nba: "basketball/nba", wnba: "basketball/wnba" };
function espnNum(v) { if (v == null || v === "") return null; const n = parseFloat(String(v).replace(/^[ou]/i, "")); return Number.isFinite(n) ? n : null; }
function espnGame(ev) {
  const c = ev?.competitions?.[0]; if (!c) return null;
  const home = (c.competitors || []).find((x) => x.homeAway === "home"), away = (c.competitors || []).find((x) => x.homeAway === "away");
  const start = c.date || ev.date;
  if (!home?.team || !away?.team || !start) return null;
  const st = c.status?.type || ev.status?.type || {};
  // While a game is being played the number may be a live line, never the pregame one, so it is not read.
  const o = st.state === "in" ? null : (c.odds || []).find((x) => /draft\s*kings/i.test(x?.provider?.name || "")) || null;
  const hs = espnNum(home.score?.value ?? home.score), vs = espnNum(away.score?.value ?? away.score);
  const ageH = (Date.now() - new Date(start).getTime()) / 36e5;
  const finished = !!st.completed && hs != null && vs != null;
  const hName = home.team.displayName || home.team.name, aName = away.team.displayName || away.team.name;
  return {
    sbr_id: `espn:${ev.id}`, source: "espn", line_source: "espn", start, home: hName, away: aName, home_nick: nick(hName), away_nick: nick(aName),
    home_score: finished ? hs : null, away_score: finished ? vs : null, final: finished, settled: finished || ageH > 24,
    spread_home: { open: o ? espnNum(o.pointSpread?.home?.open?.line) : null, close: o ? (espnNum(o.pointSpread?.home?.close?.line) ?? espnNum(o.spread)) : null, book: o ? "draftkings" : "none" },
    total: { open: o ? espnNum(o.total?.over?.open?.line) : null, close: o ? (espnNum(o.total?.over?.close?.line) ?? espnNum(o.overUnder)) : null, book: o ? "draftkings" : "none" },
    public: { home_spread_pct: null, over_pct: null },
  };
}
// Null when ESPN can't be read: it is a second source, so a failure leaves sportsbookreview's rows as they were.
async function espnGames(league, query) {
  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${ESPN_SPORT[league]}/scoreboard?${query}`, { headers: { "User-Agent": SBR_UA, Accept: "application/json" } });
    if (!res.ok) return null;
    const body = await res.json();
    return (body.events || []).map(espnGame).filter(Boolean);
  } catch (e) { return null; }
}
function gameKey(g) { return `${g.away_nick}@${g.home_nick}`; }
// True when a spread or total is DraftKings' own number (not another book, a consensus, or nothing).
function isDk(x) { return x?.book === "draftkings" && x.close != null; }
// Onto sportsbookreview's games: add the ones only ESPN lists, take DraftKings' number from ESPN where the page doesn't
// have it, and copy ESPN's final score onto a game that has none yet.
function mergeEspn(base, espn) {
  const byKey = Object.fromEntries(espn.map((g) => [gameKey(g), g]));
  for (const g of base) {
    const e = byKey[gameKey(g)];
    if (!e) continue;
    if (!isDk(g.spread_home) && isDk(e.spread_home)) { g.spread_home = e.spread_home; g.line_source = "espn"; }
    if (!isDk(g.total) && isDk(e.total)) g.total = e.total;
    if (e.final && !g.final) Object.assign(g, { home_score: e.home_score, away_score: e.away_score, final: true, settled: true });
  }
  const have = new Set(base.map(gameKey));
  return base.concat(espn.filter((g) => !have.has(gameKey(g)) && g.spread_home.close != null));
}
// Never lose a line that was already read. Against the last saved record: a game this read left out comes back as saved, a
// DraftKings number this read lacks is kept, and once a game has started ESPN's number never replaces one saved before the
// start. `line_at` is when the spread was read; `line_kept` marks one carried over from an earlier read.
function keepLines(games, cached, now) {
  const saved = Object.fromEntries((cached?.games || []).map((g) => [gameKey(g), g]));
  const at = (o) => o.line_at || cached.fetched_at;
  for (const g of games) {
    const o = saved[gameKey(g)];
    const started = !!g.start && new Date(g.start) <= new Date(now);
    const pregame = o && started && g.line_source === "espn" && new Date(at(o)) < new Date(g.start);
    if (o && isDk(o.spread_home) && (!isDk(g.spread_home) || pregame)) Object.assign(g, { spread_home: o.spread_home, line_source: o.line_source || o.source || "sbr", line_at: at(o), line_kept: true });
    else if (g.spread_home.close != null) { g.line_at = now; delete g.line_kept; }
    if (o && isDk(o.total) && (!isDk(g.total) || pregame)) g.total = o.total;
    delete saved[gameKey(g)];
  }
  const back = Object.values(saved).filter((o) => o.spread_home?.close != null).map((o) => ({
    ...o, line_at: at(o), line_kept: true, settled: o.final || (Date.now() - new Date(o.start).getTime()) / 36e5 > 24 }));
  return games.concat(back);
}
// The day's NFL slate, from that day's sportsbookreview page.
async function nflSlate(env, date) {
  const mk = await fetchMarket(env, "nfl", date);
  return mk.games.filter((m) => m.start).map(sbrGame);
}
// Re-pull any recent market day that carries a logged card and is not yet all final. The nightly pass reads each day once,
// about an hour after a Monday night game ends, when sportsbookreview may not show the final yet; without this the day is
// never read again and the card stays ungraded. Days already all final cost one KV read and no fetch.
async function refreshPendingMarkets(env, days = 10) {
  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const out = [];
  for (const league of Object.keys(SBR)) {
    const picks = await loadPicks(env, league);
    const dates = [...new Set(picks.filter((p) => !p.void && p.date && p.date >= since && p.date <= today).map((p) => p.date))].sort();
    for (const d of dates) {
      const cached = await env.LINES_KV.get(`market:${league}:${d}`, "json");
      if (cached?.all_final) continue;
      try { const r = await fetchMarket(env, league, d); out.push({ league, date: d, games: r.games.length, all_final: r.all_final }); } catch (e) { out.push({ league, date: d, error: e.message }); }
    }
  }
  return out;
}
function dateRange(from, to) { const out = []; for (let d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d = new Date(d.getTime() + 864e5)) out.push(d.toISOString().slice(0, 10)); return out; }
// Last-N trends against the closing number, per team, from cached market days before `date`.
async function trends(env, league, date, n = 10, lookbackDays = 60) {
  const days = dateRange(new Date(new Date(date + "T00:00:00Z").getTime() - lookbackDays * 864e5).toISOString().slice(0, 10), new Date(new Date(date + "T00:00:00Z").getTime() - 864e5).toISOString().slice(0, 10));
  const recs = (await Promise.all(days.map((d) => env.LINES_KV.get(`market:${league}:${d}`, "json")))).filter(Boolean);
  const byTeam = {};
  for (const r of recs) for (const g of r.games) {
    if (!g.final || g.spread_home.close == null) continue;
    const margin = g.home_score - g.away_score; const cover = margin + g.spread_home.close; // >0 home covers
    const pts = g.home_score + g.away_score; const ou = g.total.close == null ? null : pts - g.total.close;
    for (const [team, isHome] of [[g.home_nick, true], [g.away_nick, false]]) {
      (byTeam[team] ||= []).push({ date: r.date, ats: cover === 0 ? "P" : ((cover > 0) === isHome ? "W" : "L"), ou: ou == null ? null : ou === 0 ? "P" : ou > 0 ? "O" : "U", margin: isHome ? margin : -margin, side_result_pts: isHome ? cover : -cover });
    }
  }
  const out = {};
  for (const [team, list] of Object.entries(byTeam)) {
    const last = list.sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, n);
    const c = (k, v) => last.filter((x) => x[k] === v).length;
    out[team] = { games: last.length, ats: `${c("ats", "W")}-${c("ats", "L")}${c("ats", "P") ? `-${c("ats", "P")}` : ""}`, ou: `${c("ou", "O")}-${c("ou", "U")}${c("ou", "P") ? `-${c("ou", "P")}` : ""}`,
      avg_margin: +(last.reduce((s, x) => s + x.margin, 0) / (last.length || 1)).toFixed(1), avg_vs_spread: +(last.reduce((s, x) => s + x.side_result_pts, 0) / (last.length || 1)).toFixed(1) };
  }
  return out;
}

// ---------- RATINGS ----------
// Margin-based rating with recency weights, home-court adjustment, opponent adjustment
// (iterated), and shrinkage toward zero for teams with few games. Also produces
// recency-weighted points for/against for the totals projection.
function buildRatings(games, league, c, asofDate) {
  const asof = new Date(asofDate + "T00:00:00Z").getTime();
  const teams = {};
  const t = (a) => (teams[a] ||= { games: [], w: 0, pf: 0, pa: 0, lastDate: null, n: 0 });
  for (const g of games) {
    const days = Math.max(0, (asof - new Date(gameDate(g) + "T00:00:00Z").getTime()) / 864e5);
    let w = c.halfLife > 0 ? Math.pow(0.5, days / (c.halfLife * (league === "nfl" ? 7 : 1))) : 1;
    if (isPostseason(g)) w *= c.playoffWeight;
    const h = abbr(g.home_team), v = abbr(g.visitor_team);
    const hs = hScore(g), vs = vScore(g);
    // home margin with home court removed
    // capped so one blowout cannot swing a rating (the cap applies to the rating only, not to points for/against)
    let m = hs - vs - c.hca;
    if (c.marginCap > 0) m = Math.max(-c.marginCap, Math.min(c.marginCap, m));
    t(h).games.push({ opp: v, margin: m, w, date: gameDate(g) });
    t(v).games.push({ opp: h, margin: -m, w, date: gameDate(g) });
    for (const [a, pf, pa] of [[h, hs, vs], [v, vs, hs]]) {
      const T = t(a); T.w += w; T.pf += pf * w; T.pa += pa * w; T.n += 1;
      if (!T.lastDate || gameDate(g) > T.lastDate) T.lastDate = gameDate(g);
    }
  }
  const names = Object.keys(teams);
  const totalW = names.reduce((s, n) => s + teams[n].w, 0);
  const avg = totalW ? names.reduce((s, n) => s + teams[n].pf, 0) / totalW : LEAGUE_AVG_PTS[league]; // live league average
  const rating = Object.fromEntries(names.map((n) => [n, 0]));
  for (let iter = 0; iter < 25; iter++) {
    const next = {};
    for (const n of names) {
      const T = teams[n];
      let sw = 0, acc = 0;
      for (const g of T.games) { sw += g.w; acc += g.w * (g.margin + rating[g.opp]); }
      const raw = sw ? acc / sw : 0;
      const k = Math.min(1, T.n / c.priorGames); // shrink toward 0 early
      next[n] = raw * k;
    }
    const mean = names.reduce((s, n) => s + next[n], 0) / (names.length || 1);
    for (const n of names) rating[n] = next[n] - mean;
  }
  const out = {};
  for (const n of names) {
    const T = teams[n];
    const k = Math.min(1, T.n / c.priorGames);
    out[n] = {
      rating: +rating[n].toFixed(2),
      games: T.n,
      pf: +((T.w ? T.pf / T.w : avg) * k + avg * (1 - k)).toFixed(2),
      pa: +((T.w ? T.pa / T.w : avg) * k + avg * (1 - k)).toFixed(2),
      lastDate: T.lastDate,
    };
  }
  Object.defineProperty(out, "leagueAvg", { value: +avg.toFixed(2), enumerable: false });
  return out;
}

// ---------- INJURIES (NBA) ----------
// Season totals per team and player, built once a day from BALLDONTLIE box scores: who played, how often, and his scoring.
// Read-ahead is bounded, so a cold start fills in over a few hourly runs. A day is only added when every team that has a
// final that day is in the box scores; otherwise the next run tries again.
const boxKey = (date) => `boxes:nba:${LEAGUE.nba.season(new Date(date + "T00:00:00Z"))}`;
async function updateBoxTotals(env, maxDays = 6) {
  const yesterday = new Date(new Date(etDate(new Date().toISOString()) + "T00:00:00Z").getTime() - 864e5).toISOString().slice(0, 10);
  const totals = (await env.LINES_KV.get(boxKey(yesterday), "json")) || { through: null, teams: {} };
  const finals = await fetchSeasonGames(env, "nba", yesterday);
  const left = [...new Set(finals.map(gameDate))].filter((d) => !totals.through || d > totals.through).sort(), days = left.slice(0, maxDays);
  for (const d of days) {
    const rows = await bdl(env, "nba", "stats", { dates: [d] });
    const inBox = new Set(rows.map((x) => abbr(x.team)));
    const need = finals.filter((g) => gameDate(g) === d).flatMap((g) => [abbr(g.home_team), abbr(g.visitor_team)]);
    const missing = need.filter((t) => !inBox.has(t));
    if (missing.length) { await env.LINES_KV.put(boxKey(yesterday), JSON.stringify(totals)); return { through: totals.through, waiting: d, missing }; }
    addBoxScores(totals, d, rows, abbr);
  }
  const done = left.length === days.length && totals.checked !== yesterday;
  if (done) totals.checked = yesterday;
  if (days.length || done) await env.LINES_KV.put(boxKey(yesterday), JSON.stringify(totals));
  return { through: totals.through, added: days.length };
}
// The league's current injury list, read at most every 20 minutes. If a read fails, the last good list stays with its own time.
async function fetchInjuries(env) {
  const saved = await env.LINES_KV.get("injuries:nba", "json");
  if (saved && Date.now() - Date.parse(saved.at) < 20 * 60e3) return saved;
  try {
    const rows = await bdl(env, "nba", "player_injuries");
    if (!rows.length) return saved; // a league with nobody hurt is a bad read, not good news
    const rec = { at: new Date().toISOString(), players: Object.fromEntries(rows.filter((x) => x.player?.id != null).map((x) => [x.player.id, { status: x.status || null, note: String(x.description || x.return_date || "").slice(0, 160) || null }])) };
    await env.LINES_KV.put("injuries:nba", JSON.stringify(rec));
    return rec;
  } catch (e) { return saved; }
}
// Current teams, so a traded player leaves his old team on the day of the trade and not on his first game for the new one.
// Read at most every 6 hours; a failed read keeps the last one.
async function updateRosters(env) {
  const saved = await env.LINES_KV.get("rosters:nba", "json");
  if (saved && Date.now() - Date.parse(saved.at) < 6 * 36e5) return saved;
  const rows = (await bdl(env, "nba", "players/active")).filter((p) => p.id != null && p.team);
  if (rows.length < 300) return saved; // about 500 players are active; far fewer is a bad read
  const rec = { at: new Date().toISOString(), team: Object.fromEntries(rows.map((p) => [p.id, abbr(p.team)])) };
  await env.LINES_KV.put("rosters:nba", JSON.stringify(rec));
  return rec;
}
async function loadInjuries(env, date) {
  const [totals, feed, rosters] = await Promise.all([env.LINES_KV.get(boxKey(date), "json"), fetchInjuries(env), env.LINES_KV.get("rosters:nba", "json")]);
  return { totals, feed, elsewhere: newTeam(totals, rosters?.team), problem: injuryProblem({ totals, feed, date, now: Date.now() }) };
}
// One line a preview can print or a person can check: "MIN: Kuminga out -1.3, Edwards out -0.4".
function injuryText(team, a) {
  const hit = a.players.filter((p) => p.points <= -0.1 || p.points >= 0.5);
  return hit.length ? `${team}: ${hit.map((p) => `${p.name} ${p.status.toLowerCase()} ${p.points > 0 ? "+" : ""}${p.points}`).join(", ")}` : `${team}: no regular missing`;
}

function restAdj(league, lastDate, gameDate_) {
  if (!lastDate) return 0;
  const days = (new Date(gameDate_ + "T00:00:00Z") - new Date(lastDate + "T00:00:00Z")) / 864e5;
  if (league === "nfl") return 0; // bye-week effects are small and noisy; ignore in v1
  if (days <= 1) return -1.5;     // back-to-back
  if (days === 2) return -0.5;
  if (days >= 4) return +0.5;     // long rest, modest
  return 0;
}

function parseAdjust(s) {
  const out = {};
  for (const part of (s || "").split(",").map((x) => x.trim()).filter(Boolean)) {
    const m = part.match(/^([A-Za-z]{2,4}):([+-]?\d+(\.\d+)?)$/);
    if (m) out[m[1].toUpperCase()] = parseFloat(m[2]);
  }
  return out;
}

// inj: { home: {side, total}, away: {side, total} } from injuries.js; + helps that team. Left out, nothing changes.
function project(league, c, ratings, g, adjust, postseason, inj = null) {
  const h = abbr(g.home_team), v = abbr(g.visitor_team);
  const avg = ratings.leagueAvg ?? LEAGUE_AVG_PTS[league];
  const H = ratings[h] || { rating: 0, pf: avg, pa: avg, games: 0, lastDate: null };
  const V = ratings[v] || { rating: 0, pf: avg, pa: avg, games: 0, lastDate: null };
  const gd = gameDate(g);
  const restH = restAdj(league, H.lastDate, gd), restV = restAdj(league, V.lastDate, gd);
  const daysSince = (last) => (last ? Math.round((new Date(gd + "T00:00:00Z") - new Date(last + "T00:00:00Z")) / 864e5) : null);
  const adjH = adjust[h] || 0, adjV = adjust[v] || 0;
  const margin = (H.rating - V.rating) + c.hca + (restH - restV) + (adjH - adjV) + ((inj?.home.side || 0) - (inj?.away.side || 0)); // positive = home favored
  // each team's expected points: its offense vs the other's defense, centered on league average
  const ptsH = H.pf + V.pa - avg + adjH / 2;
  const ptsV = V.pf + H.pa - avg + adjV / 2;
  let total = ptsH + ptsV + (postseason ? c.playoffTotalAdj : 0) + (inj?.home.total || 0) + (inj?.away.total || 0);
  return {
    game_id: g.id, date: gd, home: h, away: v, postseason,
    projected_spread_home: +(-margin).toFixed(1),   // quoted like a book: home -6.5
    projected_total: +total.toFixed(1),
    inputs: { league_avg_pts: avg, home_rating: H.rating, away_rating: V.rating, hca: c.hca, rest_home: restH, rest_away: restV, days_since_home: daysSince(H.lastDate), days_since_away: daysSince(V.lastDate), adjust_home: adjH, adjust_away: adjV, injuries_home: inj?.home.side || 0, injuries_away: inj?.away.side || 0, home_games: H.games, away_games: V.games, home_pf_pa: [H.pf, H.pa], away_pf_pa: [V.pf, V.pa] },
  };
}

// Confidence tier from the size of the disagreement with the market.
function tier(edge, threshold) {
  const a = Math.abs(edge);
  return a >= 2 * threshold ? "STRONG" : a >= threshold ? "LEAN" : "COIN FLIP";
}
// Always returns a pick on both markets; the tier says how much to trust it.
// noStrong: the injury list should have been used and couldn't be, so the gap isn't worth the word Strong.
function lean(p, market, c, noStrong = false) {
  const out = { side: null, side_pick: null, side_edge: null, side_tier: null, total: null, total_pick: null, total_edge: null, total_tier: null };
  if (market?.spread_home != null) {
    const edge = +(market.spread_home - p.projected_spread_home).toFixed(1); // >0 means home is better value than book says
    const home = edge >= 0;
    out.side_edge = edge;
    out.side_pick = home ? "HOME" : "AWAY";
    out.side_tier = tier(edge, c.sideEdge);
    out.side = home ? `${p.home} ${market.spread_home > 0 ? "+" : ""}${market.spread_home}` : `${p.away} ${-market.spread_home > 0 ? "+" : ""}${-market.spread_home}`;
  }
  if (market?.total != null) {
    const edge = +(p.projected_total - market.total).toFixed(1);
    out.total_edge = edge;
    out.total_pick = edge >= 0 ? "OVER" : "UNDER";
    out.total_tier = tier(edge, c.totalEdge);
    out.total = `${out.total_pick} ${market.total}`;
  }
  if (noStrong) for (const k of ["side_tier", "total_tier"]) if (out[k] === "STRONG") { out[k] = "LEAN"; out.tier_note = "Strong held back: the injury list could not be used"; }
  return out;
}

// "sbr:draftkings" or "espn:draftkings" says where the spread was read and whose number it is. ":saved" means the latest read
// had no line and this is the last one we had; "+total:<book>" means the total is not from the same book as the spread.
function lineSource(m) {
  const src = (m.line_source || m.source) === "espn" ? "espn" : "sbr";
  const odd = m.total?.close != null && m.total.book !== m.spread_home.book ? `+total:${m.total.book}` : "";
  return `${src}:${m.spread_home.book}${m.line_kept ? ":saved" : ""}${odd}`;
}
// ---------- HANDLERS ----------
async function handleRatings(url, env) {
  const league = (url.searchParams.get("league") || "").toLowerCase();
  if (!LEAGUE[league]) return json({ error: "league must be wnba, nba, or nfl" }, 400);
  const asof = url.searchParams.get("asof") || new Date().toISOString().slice(0, 10);
  const c = cfg(env, league);
  const games = await fetchSeasonGames(env, league, asof);
  const ratings = buildRatings(games, league, c, asof);
  const table = Object.entries(ratings).map(([team, r]) => ({ team, ...r })).sort((a, b) => b.rating - a.rating);
  return json({ league, asof, games_used: games.length, config: c, ratings: table });
}

async function handleProjection(url, env) {
  const league = (url.searchParams.get("league") || "").toLowerCase();
  if (!LEAGUE[league]) return json({ error: "league must be wnba, nba, or nfl" }, 400);
  const date = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
  const c = cfg(env, league);
  const adjust = parseAdjust(url.searchParams.get("adjust"));
  let lines = [];
  try { lines = JSON.parse(url.searchParams.get("lines") || "[]"); } catch { return json({ error: "lines must be JSON" }, 400); }
  const byId = Object.fromEntries(lines.map((l) => [String(l.game_id), l]));
  const yesterday = new Date(new Date(date + "T00:00:00Z").getTime() - 864e5).toISOString().slice(0, 10);
  const tomorrow = new Date(new Date(date + "T00:00:00Z").getTime() + 864e5).toISOString().slice(0, 10);
  const [hist, slateRaw] = await Promise.all([
    fetchSeasonGames(env, league, yesterday),
    league === "nfl" ? nflSlate(env, date) : bdl(env, league, "games", { dates: [date, tomorrow] }), // UTC-stamped night games spill into the next day
  ]);
  const slate = slateRaw.filter((g) => gameDate(g) === date);
  const ratings = buildRatings(hist, league, c, date);
  // Market rows from sportsbookreview (best effort; the lines param still wins when given)
  let mkt = null, tr = {};
  if (url.searchParams.get("market") !== "0") {
    try { [mkt, tr] = await Promise.all([fetchMarket(env, league, date), trends(env, league, date, league === "nfl" ? 5 : 10, league === "nfl" ? 120 : 60)]); } catch (e) { mkt = { error: e.message, games: [] }; }
  }
  const inj = league === "nba" && c.injuries !== "off" ? await loadInjuries(env, date) : null;
  const mktByNick = Object.fromEntries((mkt?.games || []).map((m) => [`${m.away_nick}@${m.home_nick}`, m]));
  const games = slate.filter((g) => !isExhibition(g, league)).map((g) => {
    // A manual adjust= for a team replaces the automatic one, so nobody is counted twice.
    const none = { side: 0, total: 0, players: [], unclear: [] };
    const auto = (t) => (t in adjust ? { ...none, manual: adjust[t] } : teamAdjustment(inj.totals.teams[t], inj.feed.players, (id) => inj.elsewhere(id, t)));
    const sides = inj && !inj.problem ? { home: auto(abbr(g.home_team)), away: auto(abbr(g.visitor_team)) } : null;
    const on = c.injuries === "on";
    const p = project(league, c, ratings, g, adjust, isPostseason(g), on ? sides : null);
    const hn = nick(g.home_team?.full_name || g.home_team?.name), vn = nick(g.visitor_team?.full_name || g.visitor_team?.name);
    const m = mktByNick[`${vn}@${hn}`] || null;
    const market = byId[String(g.id)] || (m && m.spread_home.close != null ? { spread_home: m.spread_home.close, total: m.total.close, source: lineSource(m) } : null);
    const L = lean(p, market, c, on && !!inj?.problem);
    let injuries = null;
    if (inj) {
      injuries = { mode: c.injuries, applied: on && !!sides, started: isFinal(g) || (g.period ?? 0) > 0, as_of: inj.feed?.at || null, box_scores_through: inj.totals?.through || null, ...(inj.problem ? { problem: inj.problem } : {}) };
      if (sides) {
        const w = on ? null : project(league, c, ratings, g, adjust, isPostseason(g), sides);
        Object.assign(injuries, { ...sides, text: `${injuryText(p.away, sides.away)}. ${injuryText(p.home, sides.home)}.` }, w ? { with_injuries: { projected_spread_home: w.projected_spread_home, projected_total: w.projected_total, lean: lean(w, market, c) } } : {});
      }
    }
    const card = m ? {
      line: { spread_home_open: m.spread_home.open, spread_home_now: m.spread_home.close, total_open: m.total.open, total_now: m.total.close, book: m.spread_home.book, as_of: m.line_at || mkt.fetched_at || null, kept: !!m.line_kept,
        spread_move: m.spread_home.open != null && m.spread_home.close != null ? +(m.spread_home.close - m.spread_home.open).toFixed(1) : null,
        total_move: m.total.open != null && m.total.close != null ? +(m.total.close - m.total.open).toFixed(1) : null },
      public: m.public,
      trends: { home: tr[hn] || null, away: tr[vn] || null },
      rest: { home_days_since: p.inputs.rest_home, away_days_since: p.inputs.rest_away, home_days: p.inputs.days_since_home, away_days: p.inputs.days_since_away },
      league,
    } : null;
    return { ...p, home_nick: hn, away_nick: vn, market, lean: L, ...(injuries ? { injuries } : {}), card };
  });
  const count = (k) => games.reduce((acc, g) => { const t = g.lean[k]; if (t) acc[t] = (acc[t] || 0) + 1; return acc; }, {});
  return json({ league, date, games_used_for_ratings: hist.length, ...(hist.noScore ? { games_without_score: hist.noScore } : {}), league_avg_pts: ratings.leagueAvg ?? null, market_source: mkt?.error ? `unavailable: ${mkt.error}` : (mkt ? `sportsbookreview${mkt.refresh_error ? ` (last saved read; ${mkt.refresh_error})` : ""}` : "lines param only"),
    thresholds: { side: c.sideEdge, total: c.totalEdge, tiers: "STRONG >= 2x threshold, LEAN >= threshold, COIN FLIP below" },
    tiers: { side: count("side_tier"), total: count("total_tier") }, games });
}

async function handleMarket(url, env) {
  const league = (url.searchParams.get("league") || "").toLowerCase();
  if (!SBR[league]) return json({ error: "league must be wnba, nba, or nfl" }, 400);
  const date = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
  return json(await fetchMarket(env, league, date));
}
async function handleTrends(url, env) {
  const league = (url.searchParams.get("league") || "").toLowerCase();
  if (!SBR[league]) return json({ error: "league must be wnba, nba, or nfl" }, 400);
  const date = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
  const n = parseInt(url.searchParams.get("n") || "10", 10);
  return json({ league, asof: date, n, teams: await trends(env, league, date, n) });
}
// Admin: cache a range of past market days so trends have history. Max 20 days per call (two fetches per day).
async function handleBackfill(url, env) {
  const league = (url.searchParams.get("league") || "").toLowerCase();
  if (!SBR[league]) return json({ error: "league must be wnba, nba, or nfl" }, 400);
  const from = url.searchParams.get("from"), to = url.searchParams.get("to") || from;
  if (!from) return json({ error: "from required" }, 400);
  const days = dateRange(from, to).slice(0, 20);
  const done = [];
  for (const d of days) { try { const r = await fetchMarket(env, league, d); done.push({ date: d, games: r.games.length, all_final: r.all_final }); } catch (e) { done.push({ date: d, error: e.message }); } }
  return json({ league, days: done, next_from: days.length === 20 ? dateRange(days[19], days[19]).map((d) => new Date(new Date(d + "T00:00:00Z").getTime() + 864e5).toISOString().slice(0, 10))[0] : null });
}

async function handlePick(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || !LEAGUE[b.league] || !b.game_id) return json({ error: "league and game_id required" }, 400);
  const key = `pick:${b.league}:${b.game_id}`;
  const existing = JSON.parse((await env.LINES_KV.get(key)) || "{}");
  const rec = { ...existing, league: b.league, game_id: b.game_id, side: b.side ?? existing.side ?? null, total_side: b.total_side ?? existing.total_side ?? null,
    spread_home_at_pick: b.spread_home_at_pick ?? existing.spread_home_at_pick ?? null, total_at_pick: b.total_at_pick ?? existing.total_at_pick ?? null,
    projected_spread_home: b.projected_spread_home ?? existing.projected_spread_home ?? null, projected_total: b.projected_total ?? existing.projected_total ?? null,
    side_tier: b.side_tier ?? existing.side_tier ?? null, total_tier: b.total_tier ?? existing.total_tier ?? null,
    access: (b.access ?? existing.access ?? "free") === "intel" ? "intel" : "free", // free = in the open; intel = behind the gate
    override: b.override ?? existing.override ?? false, note: b.note ?? existing.note ?? null, source_post_id: b.source_post_id ?? existing.source_post_id ?? null,
    // slate identity (ET date, abbreviations, SBR nicknames, postseason) lets the ledger list and grade the card from the
    // cached market page when BALLDONTLIE is rate-limited or down; log_picks.py sends these from the projection row
    date: b.date ?? existing.date ?? null, home: b.home ?? existing.home ?? null, away: b.away ?? existing.away ?? null,
    home_nick: b.home_nick ?? existing.home_nick ?? null, away_nick: b.away_nick ?? existing.away_nick ?? null, postseason: b.postseason ?? existing.postseason ?? false,
    void: existing.void ?? false, void_reason: existing.void_reason ?? null, picked_at: existing.picked_at || new Date().toISOString() };
  await env.LINES_KV.put(key, JSON.stringify(rec));
  return json({ ok: true, pick: rec });
}
async function handleClose(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || !LEAGUE[b.league] || !b.game_id) return json({ error: "league and game_id required" }, 400);
  const key = `pick:${b.league}:${b.game_id}`;
  const rec = JSON.parse((await env.LINES_KV.get(key)) || "null");
  if (!rec) return json({ error: "no pick logged for that game" }, 404);
  rec.spread_home_close = b.spread_home_close ?? rec.spread_home_close ?? null;
  rec.total_close = b.total_close ?? rec.total_close ?? null;
  rec.closed_at = new Date().toISOString();
  await env.LINES_KV.put(key, JSON.stringify(rec));
  return json({ ok: true, pick: rec });
}


// ---------- INGEST (previews -> ledger) ----------
// Abbreviations as the previews print them -> SBR nickname (last word of the full team name, lowercased).
const NICK = {
  nfl: { ARI:"cardinals",ATL:"falcons",BAL:"ravens",BUF:"bills",CAR:"panthers",CHI:"bears",CIN:"bengals",CLE:"browns",DAL:"cowboys",DEN:"broncos",DET:"lions",GB:"packers",HOU:"texans",IND:"colts",JAX:"jaguars",KC:"chiefs",LV:"raiders",LAC:"chargers",LAR:"rams",MIA:"dolphins",MIN:"vikings",NE:"patriots",NO:"saints",NYG:"giants",NYJ:"jets",PHI:"eagles",PIT:"steelers",SF:"49ers",SEA:"seahawks",TB:"buccaneers",TEN:"titans",WAS:"commanders" },
  nba: { ATL:"hawks",BOS:"celtics",BKN:"nets",CHA:"hornets",CHI:"bulls",CLE:"cavaliers",DAL:"mavericks",DEN:"nuggets",DET:"pistons",GSW:"warriors",HOU:"rockets",IND:"pacers",LAC:"clippers",LAL:"lakers",MEM:"grizzlies",MIA:"heat",MIL:"bucks",MIN:"timberwolves",NOP:"pelicans",NYK:"knicks",OKC:"thunder",ORL:"magic",PHI:"76ers",PHX:"suns",POR:"blazers",SAC:"kings",SAS:"spurs",TOR:"raptors",UTA:"jazz",WAS:"wizards" },
  wnba: { ATL:"dream",CHI:"sky",CON:"sun",DAL:"wings",GS:"valkyries",IND:"fever",LV:"aces",LA:"sparks",MIN:"lynx",NY:"liberty",PHX:"mercury",POR:"fire",SEA:"storm",TOR:"tempo",WAS:"mystics" },
};
const ALIAS = {
  nfl: { WSH:"WAS",JAC:"JAX",GNB:"GB",KAN:"KC",LVR:"LV",NOR:"NO",NWE:"NE",SFO:"SF",TAM:"TB",LA:"LAR" },
  nba: { GS:"GSW",NY:"NYK",NO:"NOP",SA:"SAS",PHO:"PHX",UTAH:"UTA",BRK:"BKN",WSH:"WAS",CHO:"CHA",NOR:"NOP" },
  wnba: { GSV:"GS",LVA:"LV",LAS:"LA",NYL:"NY",PHO:"PHX",CONN:"CON",WSH:"WAS" },
};
const TIER_IN = { "toss-up":"COIN FLIP","toss up":"COIN FLIP",tossup:"COIN FLIP","coin flip":"COIN FLIP",lean:"LEAN",strong:"STRONG" };
function normAbbr(league, a) { a = String(a || "").toUpperCase(); return ALIAS[league]?.[a] || a; }
function htmlToText(h) {
  return String(h || "").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&middot;|&#183;|&#xB7;/gi, "·").replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/−/g, "-").replace(/\s+/g, " ");
}
// Which league a preview belongs to: title and tags first (WNBA before NBA, since one contains the other), then the
// abbreviations on its cards.
function leagueOfPost(post, cardsText) {
  const hay = `${post.title || ""} ${post.subtitle || ""} ${(post.content_tags || []).join(" ")}`;
  if (/\bWNBA\b/i.test(hay)) return "wnba";
  if (/\bNFL\b/i.test(hay)) return "nfl";
  if (/\bNBA\b|THE READ/i.test(hay)) return "nba";
  const ab = [...cardsText.matchAll(/THE CARD\s*·\s*([A-Z]{2,4})\s*(?:@|vs\.?)\s*([A-Z]{2,4})/gi)].flatMap((m) => [m[1], m[2]]);
  for (const L of ["nfl", "nba", "wnba"]) if (ab.length && ab.every((a) => NICK[L][normAbbr(L, a)])) return L;
  return null;
}
const LEAN_TIER = String.raw`\(([A-Za-z -]+)\)`, LEAN_TEAM = String.raw`(?:Lean|LEAN)\s*:?\s*([A-Z]{2,4})\s*([+-]?\d+(?:\.\d+)?|PK|pk)\s*` + LEAN_TIER;
const LEAN_FULL = new RegExp(LEAN_TEAM + String.raw`\s*·\s*(Over|Under|OVER|UNDER)\s*[↑↓]?\s*(\d+(?:\.\d+)?)\s*` + LEAN_TIER);
const LEAN_SIDE = new RegExp(LEAN_TEAM + String.raw`(?!\s*,)`);
// Every THE CARD block in a blob of web content -> {away, home, team, spread, side_tier, total_side, total, total_tier}.
function parseCards(league, text) {
  const out = [], bad = [], pending = [];
  const parts = text.split(/(?=THE CARD\s*·)/).filter((x) => /^THE CARD\s*·/.test(x));
  for (const part of parts) {
    // "AWAY @ HOME" normally; a neutral-site game is printed "A vs. B" and its home side is settled against the market page.
    const g = part.match(/^THE CARD\s*·\s*([A-Z]{2,4})\s*(?:@|vs\.?)\s*([A-Z]{2,4})/i);
    const neutral = !!g && !/@/.test(g[0]);
    // Side lean with an optional total: "Lean MIA -1.5 (Toss-up)" or "Lean MIA -1.5 (Toss-up) · Under 242.5 (Lean)".
    // Team codes are matched in capitals only, so the write-up's own sentence ("Lean Utah +8.5 (Toss-up), and lean the
    // under ...") is not read as the row: "Utah" is short enough to pass for a code. The full row is looked for first, for
    // names that are printed as codes ("Lean LA -4.5 (Lean), and ..."); a side-only row is never followed by a comma.
    const l = part.match(LEAN_FULL) || part.match(LEAN_SIDE);
    if (!g || !l) { bad.push(part.slice(0, 90)); if (g) pending.push(`${normAbbr(league, g[1])}@${normAbbr(league, g[2])}`); continue; }
    const away = normAbbr(league, g[1]), home = normAbbr(league, g[2]), team = normAbbr(league, l[1]);
    const st = TIER_IN[l[3].trim().toLowerCase()], tt = l[4] ? TIER_IN[l[6].trim().toLowerCase()] : null;
    if (!NICK[league][away] || !NICK[league][home] || (team !== home && team !== away) || !st || (l[4] && !tt)) { bad.push(part.slice(0, 90)); continue; }
    const spr = l[2].toUpperCase() === "PK" ? 0 : parseFloat(l[2]);
    out.push({ away, home, side: team === home ? "HOME" : "AWAY", spread_home_at_pick: team === home ? spr : -spr, side_tier: st,
      neutral, total_side: l[4] ? l[4].toUpperCase() : null, total_at_pick: l[4] ? parseFloat(l[5]) : null, total_tier: tt, lean_text: `${team} ${spr > 0 ? "+" : ""}${spr}` });
  }
  return { cards: out, bad, pending };
}
async function beehiivPosts(env, hours, limit = 12) {
  const since = Math.floor(Date.now() / 1000) - hours * 3600;
  const base = `https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/posts`;
  // `expand` must be sent as an array (expand[]=a&expand[]=b): a comma list returns no content, a repeated plain key keeps only the last. status=confirmed means published.
  const q = `status=confirmed&platform=all&order_by=publish_date&direction=desc&limit=${Math.min(100, Math.max(1, limit))}&expand[]=free_web_content&expand[]=premium_web_content`;
  let res;
  for (let attempt = 0; attempt < 5; attempt++) {
    res = await fetch(`${base}?${q}`, { headers: { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, Accept: "application/json" } });
    if (res.status !== 202) break; // 202 = content still rendering; wait Retry-After (capped) and try again
    await new Promise((r) => setTimeout(r, Math.min(8, parseInt(res.headers.get("Retry-After") || "3", 10)) * 1000));
  }
  // A 202 that never settles must surface as an error, not as "no posts": the next hourly pass retries.
  if (res.status === 202) throw new Error("beehiiv 202: content still rendering after 5 tries");
  if (!res.ok) throw new Error(`beehiiv ${res.status}: ${(await res.text().catch(() => "")).slice(0, 160)}`);
  const body = await res.json();
  const data = body.data || [];
  const kept = data.filter((p) => (p.publish_date || 0) >= since && (p.platform === "both" || p.platform === "web" || !p.platform));
  // Diagnostics for the status endpoint: what Beehiiv returned before the window filter.
  kept.diag = { status: res.status, returned: data.length, newest: data[0] ? { title: data[0].title, publish_date: data[0].publish_date, platform: data[0].platform, status: data[0].status, has_premium: !!data[0].content?.premium?.web, has_free: !!data[0].content?.free?.web } : null, since, keys: Object.keys(body).slice(0, 8) };
  return kept;
}
// The list call has returned only the premium render in practice; fetch the free render per post when it is missing.
async function beehiivFreeWeb(env, postId) {
  const res = await fetch(`https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/posts/${postId}?expand[]=free_web_content`, { headers: { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, Accept: "application/json" } });
  if (!res.ok) return "";
  const d = (await res.json()).data || {};
  return d.content?.free?.web || "";
}
// Place a card on a date: the first day from publish day forward (7 max) whose cached market page has that matchup.
// Cached days are checked first; only then are missing days fetched, in order, until every card is placed.
async function placeCards(env, league, pubDate, cards) {
  const days = []; for (let i = 0; i < 7; i++) days.push(new Date(new Date(pubDate + "T00:00:00Z").getTime() + i * 864e5).toISOString().slice(0, 10));
  const pending = new Set(cards.map((_, i) => i));
  const startOf = (mk, h, a) => mk.games.find((x) => x.home_nick === NICK[league][h] && x.away_nick === NICK[league][a])?.start || null;
  const tryDay = (mk, d) => { for (const i of [...pending]) {
    const c = cards[i];
    const hit = (h, a) => mk?.games?.some((x) => x.home_nick === NICK[league][h] && x.away_nick === NICK[league][a]);
    if (hit(c.home, c.away)) { c.date = d; c.start = startOf(mk, c.home, c.away); pending.delete(i); }
    else if (c.neutral && hit(c.away, c.home)) { // printed the other way round: swap teams and the side/spread that go with them
      [c.home, c.away] = [c.away, c.home]; c.side = c.side === "HOME" ? "AWAY" : "HOME"; c.spread_home_at_pick = -c.spread_home_at_pick; c.date = d; c.start = startOf(mk, c.home, c.away); pending.delete(i);
    }
  } };
  for (const d of days) { if (!pending.size) break; tryDay(await env.LINES_KV.get(`market:${league}:${d}`, "json"), d); }
  for (const d of days) { if (!pending.size) break; try { tryDay(await fetchMarket(env, league, d), d); } catch (e) { /* SBR gap: fall through */ } }
  // Unplaced: a daily league plays the day the preview ran; an NFL preview is a Sunday slate unless it says otherwise.
  for (const i of pending) { const c = cards[i]; c.date = league === "nfl" ? days.find((d) => new Date(d + "T00:00:00Z").getUTCDay() === 0) || pubDate : pubDate; c.date_unplaced = true; }
}
async function runIngest(env, hours = 48, limit = 12) {
  const run = { at: new Date().toISOString(), hours, limit, posts: [], logged: 0, already: 0, unparsed: 0, error: null };
  if (!env.BEEHIIV_API_KEY || !env.BEEHIIV_PUBLICATION_ID) { run.error = "BEEHIIV_API_KEY / BEEHIIV_PUBLICATION_ID not set"; await env.LINES_KV.put("ingest:last", JSON.stringify(run)); return run; }
  let posts = [];
  try { posts = await beehiivPosts(env, hours, limit); run.beehiiv = posts.diag || null; } catch (e) { run.error = e.message; await env.LINES_KV.put("ingest:last", JSON.stringify(run)); return run; }
  const existing = {};
  let entry_free_source = "none";
  for (const post of posts) {
    const premium = htmlToText(post.content?.premium?.web || "");
    let free = htmlToText(post.content?.free?.web || "");
    const all = premium.includes("THE CARD") ? premium : free;
    if (!all.includes("THE CARD")) continue;
    // Only previews are a source of leans. Newsletters and recaps quote the cards and would otherwise count as unparsed.
    if (!/preview/i.test(`${post.title || ""} ${(post.content_tags || []).join(" ")}`)) continue;
    if (!free) { try { free = htmlToText(await beehiivFreeWeb(env, post.id)); } catch (e) { free = ""; } }
    entry_free_source = post.content?.free?.web ? "list" : free ? "post" : "none";
    const league = leagueOfPost(post, all);
    const entry = { id: post.id, title: post.title, league, cards: 0, logged: [], already: [], unparsed: [], free_chars: free.length, premium_chars: premium.length, free_cards: 0, free_source: entry_free_source };
    run.posts.push(entry);
    if (!league) { entry.unparsed.push("league not identified"); run.unparsed++; continue; }
    const { cards, bad, pending } = parseCards(league, all);
    const freeKeys = new Set(parseCards(league, free).cards.map((c) => `${c.away}@${c.home}`));
    entry.free_cards = freeKeys.size;
    entry.cards = cards.length; entry.unparsed = bad; run.unparsed += bad.length;
    // Cards published without a lean (no line yet). The Record counts leans printed before tip-off, so a card seen here
    // without one, whose lean first shows up after its game has started, is listed as late and never logged.
    const waitKey = `waiting:${post.id}`;
    const waiting = new Set([...((await env.LINES_KV.get(waitKey, "json")) || []), ...pending]);
    if (pending.length) await env.LINES_KV.put(waitKey, JSON.stringify([...waiting]), { expirationTtl: 7 * 86400 });
    if (!cards.length) continue;
    existing[league] ||= await loadPicks(env, league);
    await placeCards(env, league, etDate(new Date(post.publish_date * 1000).toISOString()), cards);
    for (const c of cards) {
      const dup = existing[league].find((p) => (p.date === c.date && p.home === c.home && p.away === c.away) || p.game_id === `${c.date}-${c.away}-${c.home}`);
      // A card first logged on an assumed date (its game wasn't on the market page yet) moves to its real date once the
      // page has it, instead of being logged a second time. Same post, same teams: the printed lean is not touched.
      const loose = !dup && !c.date_unplaced && existing[league].find((p) => p.source === "ingest" && p.source_post_id === post.id
        && p.home === c.home && p.away === c.away && String(p.note || "").startsWith("date assumed"));
      if (loose) {
        const oldId = loose.game_id;
        Object.assign(loose, { game_id: `${c.date}-${c.away}-${c.home}`, date: c.date, note: null });
        await env.LINES_KV.put(`pick:${league}:${loose.game_id}`, JSON.stringify(loose));
        await env.LINES_KV.delete(`pick:${league}:${oldId}`);
        entry.already.push(`${c.away}@${c.home} (date -> ${c.date})`); run.already++; continue;
      }
      if (dup) {
        // Never rewrite a lean, but an ingest-sourced card may have been logged before the free render was readable.
        const acc = freeKeys.has(`${c.away}@${c.home}`) ? "free" : "intel";
        if (dup.source === "ingest" && free && dup.access !== acc) { dup.access = acc; await env.LINES_KV.put(`pick:${league}:${dup.game_id}`, JSON.stringify(dup)); entry.already.push(`${c.away}@${c.home} (access -> ${acc})`); }
        else entry.already.push(`${c.away}@${c.home}`);
        run.already++; continue;
      }
      if (waiting.has(`${c.away}@${c.home}`) && c.start && new Date(c.start) <= new Date()) { (entry.late ||= []).push(`${c.away}@${c.home} ${c.date}`); continue; }
      const rec = { league, game_id: `${c.date}-${c.away}-${c.home}`, date: c.date, home: c.home, away: c.away, home_nick: NICK[league][c.home], away_nick: NICK[league][c.away], postseason: false,
        side: c.side, spread_home_at_pick: c.spread_home_at_pick, total_side: c.total_side, total_at_pick: c.total_at_pick, side_tier: c.side_tier, total_tier: c.total_tier,
        access: freeKeys.has(`${c.away}@${c.home}`) ? "free" : "intel", override: false, source_post_id: post.id, source: "ingest", lean_text: c.lean_text,
        note: c.date_unplaced ? "date assumed: matchup not found on the market page at ingest" : null, void: false, void_reason: null, picked_at: new Date().toISOString() };
      await env.LINES_KV.put(`pick:${league}:${rec.game_id}`, JSON.stringify(rec));
      existing[league].push(rec); entry.logged.push(`${c.away}@${c.home} ${c.date}`); run.logged++;
    }
  }
  await env.LINES_KV.put("ingest:last", JSON.stringify(run));
  return run;
}

// ---------- THE RECORD ----------
// One graded ledger feeds the recap block, the Monday social rows and the record page.
// Storage stays one KV record per game (pick:<league>:<game_id>); the ledger is emitted one row
// per market (side, total) so every cut below is a group-by. Nothing derived is stored.
//
// Vocabulary (fixed): cleared / missed / push / void. A push lands exactly on the number and counts
// in neither the numerator nor the denominator of a rate. A void (postponed, no closing number,
// card withdrawn before kickoff) is listed as "no result" and excluded from every count.
// A segment is the reset boundary: <league>-<season>-regular | -playoffs. A chapter is a grouping
// inside a segment: NFL league week, NBA calendar month, nothing for a WNBA playoff run.
const RATE_GATE = 20;   // cards (cleared+missed) before a rate is printed without the "early" flag
const TIER_GATE = 8;    // cards in a tier before that tier row is shown, and only once the segment clears RATE_GATE
const SEGMENT_IDLE_DAYS = 14; // a segment with no graded card in this many days is reported as final

function seasonOf(league, date) { return LEAGUE[league].season(new Date(date + "T00:00:00Z")); }
function segmentOf(league, g) {
  const date = gameDate(g);
  const phase = isPostseason(g) ? "playoffs" : "regular";
  return { segment: `${league}-${seasonOf(league, date)}-${phase}`, phase, season: seasonOf(league, date),
    segment_label: `${league.toUpperCase()} ${phase === "playoffs" ? "playoffs" : "regular season"}` };
}
function chapterOf(league, date) {
  if (league === "nfl") return `Week ${nflWeek(date)}`;
  if (league === "nba") return new Date(date + "T00:00:00Z").toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return null;
}
function recordStr(t) { return `${t.w}-${t.l}${t.p ? `-${t.p}` : ""}`; }
function rate(t) { const n = t.w + t.l; return n ? +((100 * t.w) / n).toFixed(1) : null; }
// Every published record carries its denominator and an early flag below the gate.
function cut(t) { const n = t.w + t.l; return { record: recordStr(t), cleared: t.w, missed: t.l, push: t.p, cards: t.w + t.l + t.p, rated: n, pct: rate(t), early: n < RATE_GATE }; }
const tally0 = () => ({ w: 0, l: 0, p: 0 });
const add = (t, res) => { if (res === "cleared") t.w++; else if (res === "missed") t.l++; else if (res === "push") t.p++; };

async function loadPicks(env, league) {
  const keys = []; let cursor;
  do { const page = await env.LINES_KV.list({ prefix: `pick:${league}:`, cursor }); keys.push(...page.keys.map((k) => k.name)); cursor = page.list_complete ? undefined : page.cursor; } while (cursor);
  return (await Promise.all(keys.map((k) => env.LINES_KV.get(k, "json")))).filter(Boolean);
}
async function loadFinals(env, league, ids) {
  const cached = (await Promise.all(ids.map((id) => env.LINES_KV.get(`final:${league}:${id}`, "json")))).filter(Boolean);
  const have = new Set(cached.map((g) => String(g.id)));
  // Only numeric ids are BALLDONTLIE game ids. Identity ids ("2026-10-17-ATL-GS", from log_picks / the backfill) grade from
  // the cached market page; sending them here makes BALLDONTLIE ignore the filter and page through the whole schedule.
  const need = league === "nfl" ? [] : ids.filter((id) => !have.has(String(id)) && /^\d+$/.test(String(id))); // NFL grades from sportsbookreview
  let fresh = [];
  if (need.length) { try { fresh = await bdl(env, league, "games", { ids: need }); } catch (e) { fresh = []; } } // a 429 degrades to "not yet graded", never to an error page
  for (const g of fresh) if (isFinal(g)) await env.LINES_KV.put(`final:${league}:${g.id}`, JSON.stringify(g));
  return Object.fromEntries([...cached, ...fresh].map((g) => [String(g.id), g]));
}
// Identity-id picks (ingest, backfill): find their BALLDONTLIE game by date and team nicknames. The sportsbookreview page
// often never fills in a score, so this is the primary source of finals for those picks; one fetch per league-day, cached
// 10 minutes while games are pending and a week once the day is all final.
async function loadFinalsByDate(env, league, picks) {
  const out = {};
  if (league === "nfl") return out; // NFL finals come from the sportsbookreview market pages (see gradeLeague's fallback)
  const need = picks.filter((p) => !/^\d+$/.test(String(p.game_id)) && p.date && p.home_nick && p.away_nick);
  const dates = [...new Set(need.map((p) => p.date))].filter((d) => d <= new Date().toISOString().slice(0, 10));
  for (const d of dates) {
    const key = `bdlday:${league}:${d}`;
    let games = await env.LINES_KV.get(key, "json");
    if (!games) {
      try { games = await bdl(env, league, "games", { dates: [d] }); } catch (e) { continue; }
      const done = games.length > 0 && games.every((g) => isFinal(g));
      await env.LINES_KV.put(key, JSON.stringify(games), { expirationTtl: done ? 7 * 86400 : 600 });
    }
    for (const p of need) {
      if (p.date !== d) continue;
      const g = games.find((x) => nick(x.home_team?.full_name || x.home_team?.name) === p.home_nick && nick(x.visitor_team?.full_name || x.visitor_team?.name) === p.away_nick);
      if (g) out[String(p.game_id)] = g;
    }
  }
  return out;
}

// Grade every logged card for a league. Returns ledger rows, one per market.
async function gradeLeague(env, league) {
  const picks = await loadPicks(env, league);
  const byId = { ...(await loadFinalsByDate(env, league, picks)), ...(await loadFinals(env, league, picks.map((p) => p.game_id))) };
  const rows = [];
  for (const p of picks) {
    let g = byId[String(p.game_id)];
    // No BALLDONTLIE record (rate-limited, or the game is still pending): fall back to the slate identity stored on the
    // pick and the cached sportsbookreview page, which carries the final score once the game is over. A pick with
    // neither can't be placed on a date and is skipped (log_picks.py always stores the identity).
    let m = null;
    const pdate = g ? gameDate(g) : p.date;
    if (!pdate) continue;
    const hn = g ? nick(g.home_team?.full_name || g.home_team?.name) : p.home_nick, vn = g ? nick(g.visitor_team?.full_name || g.visitor_team?.name) : p.away_nick;
    if (p.spread_home_close == null || p.total_close == null || !g) {
      const mk = await env.LINES_KV.get(`market:${league}:${pdate}`, "json");
      m = mk?.games?.find((x) => x.home_nick === hn && x.away_nick === vn) || null;
      if (m) { p.spread_home_close ??= m.spread_home.close; p.total_close ??= m.total.close; }
    }
    if (!g) {
      const fin = m && m.final && m.home_score != null && m.away_score != null;
      g = { id: p.game_id, date: pdate, status: fin ? "Final" : "Scheduled", postseason: !!p.postseason,
        home_team: { abbreviation: p.home || (hn || "").toUpperCase() }, visitor_team: { abbreviation: p.away || (vn || "").toUpperCase() },
        home_team_score: fin ? m.home_score : null, visitor_team_score: fin ? m.away_score : null };
    }
    const date = gameDate(g);
    const seg = segmentOf(league, g);
    const base = { league, ...seg, chapter: chapterOf(league, date), date, game_id: p.game_id, matchup: `${abbr(g.visitor_team)} @ ${abbr(g.home_team)}`,
      access: p.access === "intel" ? "intel" : "free", override: !!p.override, source_post_id: p.source_post_id || null,
      final: isFinal(g) ? `${vScore(g)}-${hScore(g)}` : null, graded: isFinal(g) && !p.void };
    const voidRow = (extra) => ({ ...base, ...extra, result: "void", void_reason: p.void_reason || "no result", margin_vs_number: null, clv_points: null, graded: false });
    if (p.side && p.spread_home_at_pick != null) {
      const pickedHome = p.side === "HOME";
      const lean = `${abbr(pickedHome ? g.home_team : g.visitor_team)} ${sp(pickedHome ? p.spread_home_at_pick : -p.spread_home_at_pick)}`;
      const r = { market: "side", lean, tier: tierWord(p.side_tier), number_at_pick: p.spread_home_at_pick, number_close: p.spread_home_close ?? null, result: null, margin_vs_number: null, clv_points: null };
      if (p.void) rows.push(voidRow(r));
      else {
        if (isFinal(g)) {
          const homeCover = (hScore(g) - vScore(g)) + p.spread_home_at_pick; // >0 home covers
          r.margin_vs_number = +(pickedHome ? homeCover : -homeCover).toFixed(1);
          r.result = homeCover === 0 ? "push" : ((homeCover > 0) === pickedHome ? "cleared" : "missed");
        }
        if (p.spread_home_close != null) r.clv_points = +(pickedHome ? (p.spread_home_at_pick - p.spread_home_close) : (p.spread_home_close - p.spread_home_at_pick)).toFixed(1);
        rows.push({ ...base, ...r });
      }
    }
    if (p.total_side && p.total_at_pick != null) {
      const r = { market: "total", lean: `${p.total_side === "OVER" ? "Over" : "Under"} ${p.total_at_pick}`, tier: tierWord(p.total_tier), number_at_pick: p.total_at_pick, number_close: p.total_close ?? null, result: null, margin_vs_number: null, clv_points: null };
      if (p.void) rows.push(voidRow(r));
      else {
        if (isFinal(g)) {
          const pts = hScore(g) + vScore(g);
          r.margin_vs_number = +((p.total_side === "OVER" ? 1 : -1) * (pts - p.total_at_pick)).toFixed(1);
          r.result = pts === p.total_at_pick ? "push" : (((pts > p.total_at_pick) === (p.total_side === "OVER")) ? "cleared" : "missed");
        }
        if (p.total_close != null) r.clv_points = +(p.total_side === "OVER" ? (p.total_close - p.total_at_pick) : (p.total_at_pick - p.total_close)).toFixed(1);
        rows.push({ ...base, ...r });
      }
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
function tierWord(t) { return ({ STRONG: "strong", LEAN: "lean", "COIN FLIP": "tossup", TOSSUP: "tossup", "TOSS-UP": "tossup" })[String(t || "").toUpperCase()] || null; }
function sp(x) { return x == null ? "" : x === 0 ? "PK" : (x > 0 ? `+${x}` : `${x}`); }

// Aggregate a set of graded rows into the published cuts.
function summarize(rows) {
  const out = { side: tally0(), total: tally0(), void: 0, clv: { side: [], total: [] }, by_tier: {}, by_access: { free: { side: tally0(), total: tally0() }, intel: { side: tally0(), total: tally0() } } };
  for (const r of rows) {
    if (r.result === "void") { out.void++; continue; }
    if (!r.result) continue;
    add(out[r.market], r.result); add(out.by_access[r.access][r.market], r.result);
    if (r.tier) { out.by_tier[r.tier] ||= { side: tally0(), total: tally0() }; add(out.by_tier[r.tier][r.market], r.result); }
    if (r.clv_points != null) out.clv[r.market].push(r.clv_points);
  }
  const mean = (a) => (a.length ? +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : null);
  const gateOpen = (out.side.w + out.side.l) >= RATE_GATE || (out.total.w + out.total.l) >= RATE_GATE;
  return {
    side: cut(out.side), total: cut(out.total), void: out.void, cards: out.side.w + out.side.l + out.side.p + out.total.w + out.total.l + out.total.p,
    closing_line_value: { side_avg_points: mean(out.clv.side), side_n: out.clv.side.length, total_avg_points: mean(out.clv.total), total_n: out.clv.total.length },
    // Tier rows are published only once the segment clears the rate gate and the tier itself has TIER_GATE cards in that market.
    by_tier: Object.fromEntries(["strong", "lean", "tossup"].filter((t) => out.by_tier[t]).map((t) => [t, {
      side: { ...cut(out.by_tier[t].side), shown: gateOpen && (out.by_tier[t].side.w + out.by_tier[t].side.l) >= TIER_GATE },
      total: { ...cut(out.by_tier[t].total), shown: gateOpen && (out.by_tier[t].total.w + out.by_tier[t].total.l) >= TIER_GATE } }])),
    tiers_shown: gateOpen,
    by_access: { free: { side: cut(out.by_access.free.side), total: cut(out.by_access.free.total) }, intel: { side: cut(out.by_access.intel.side), total: cut(out.by_access.intel.total) } },
  };
}

// GET /api/lines/record?league=wnba[&from=][&to=]  -- the full graded ledger plus the cuts over that window (back-compatible shape kept under `record`).
async function handleRecord(url, env) {
  const league = (url.searchParams.get("league") || "").toLowerCase();
  if (!LEAGUE[league]) return json({ error: "league must be wnba, nba, or nfl" }, 400);
  const from = url.searchParams.get("from") || "2000-01-01", to = url.searchParams.get("to") || "2999-12-31";
  const rows = (await gradeLeague(env, league)).filter((r) => r.date >= from && r.date <= to);
  const s = summarize(rows);
  return json({ league, from, to, record: { side: s.side.record, side_pct: s.side.pct, total: s.total.record, total_pct: s.total.pct }, ...s, picks: rows });
}

// GET /api/lines/record/summary?asof=YYYY-MM-DD[&league=nfl][&slate=YYYY-MM-DD]
// Every published cut in one call: per league, per segment -> season-to-date, the slate (the 7 days
// through asof, or one day when slate= is given), chapters, tiers, access split, CLV, voids.
// `asof` defaults to today (ET). Rows dated after asof are ignored so a Monday post "through Sunday"
// and a recap for a given day both reproduce exactly later.
async function handleRecordSummary(url, env) {
  const asof = url.searchParams.get("asof") || etDate(new Date().toISOString());
  const slateDay = url.searchParams.get("slate");
  const slateFrom = slateDay || new Date(new Date(asof + "T00:00:00Z").getTime() - 6 * 864e5).toISOString().slice(0, 10);
  const slateTo = slateDay || asof;
  const leagues = url.searchParams.get("league") ? [url.searchParams.get("league").toLowerCase()] : Object.keys(LEAGUE);
  const out = { asof, slate: { from: slateFrom, to: slateTo, label: slateDay ? slateDay : `7 days through ${asof}` }, gates: { rate_cards: RATE_GATE, tier_cards: TIER_GATE }, leagues: {} };
  for (const league of leagues) {
    if (!LEAGUE[league]) continue;
    const all = (await gradeLeague(env, league)).filter((r) => r.date <= asof);
    const segments = {};
    for (const r of all) (segments[r.segment] ||= { segment: r.segment, label: r.segment_label, season: r.season, phase: r.phase, rows: [] }).rows.push(r);
    const segOut = [];
    for (const seg of Object.values(segments).sort((a, b) => (a.rows[0].date < b.rows[0].date ? 1 : -1))) {
      const graded = seg.rows.filter((r) => r.result);
      const lastDate = graded.length ? graded.map((r) => r.date).sort().slice(-1)[0] : null;
      const idleDays = lastDate ? Math.round((new Date(asof + "T00:00:00Z") - new Date(lastDate + "T00:00:00Z")) / 864e5) : null;
      const chapters = {};
      for (const r of seg.rows) if (r.chapter) (chapters[r.chapter] ||= []).push(r);
      segOut.push({
        ...seg, rows: undefined,
        status: idleDays != null && idleDays > SEGMENT_IDLE_DAYS ? "final" : "active",
        through: lastDate, chapter_now: chapterOf(league, asof),
        season_to_date: summarize(seg.rows),
        slate: { ...summarize(seg.rows.filter((r) => r.date >= slateFrom && r.date <= slateTo)), from: slateFrom, to: slateTo,
          cards: seg.rows.filter((r) => r.date >= slateFrom && r.date <= slateTo && r.result) },
        chapters: Object.entries(chapters).map(([name, rs]) => ({ chapter: name, ...summarize(rs) })),
        pending: seg.rows.filter((r) => !r.result).length,
        ledger: seg.rows,
      });
    }
    out.leagues[league] = { segments: segOut };
  }
  return json(out);
}

// POST /api/lines/pick/delete (admin) body: {league, game_id}  -- remove a logged card entirely (duplicates, test entries).
async function handleDeletePick(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || !LEAGUE[b.league] || !b.game_id) return json({ error: "league and game_id required" }, 400);
  const key = `pick:${b.league}:${b.game_id}`;
  const existed = !!(await env.LINES_KV.get(key));
  await env.LINES_KV.delete(key);
  return json({ ok: true, deleted: existed, key });
}

// POST /api/lines/void (admin) body: {league, game_id, reason}  -- postponed, no closing number, withdrawn before kickoff.
async function handleVoid(request, env) {
  const b = await request.json().catch(() => null);
  if (!b || !LEAGUE[b.league] || !b.game_id) return json({ error: "league and game_id required" }, 400);
  const key = `pick:${b.league}:${b.game_id}`;
  const rec = JSON.parse((await env.LINES_KV.get(key)) || "null");
  if (!rec) return json({ error: "no pick logged for that game" }, 404);
  rec.void = b.undo ? false : true; rec.void_reason = b.undo ? null : (b.reason || "no result"); rec.voided_at = new Date().toISOString();
  await env.LINES_KV.put(key, JSON.stringify(rec));
  return json({ ok: true, pick: rec });
}

// ---------- ROUTINE MIRROR (D1) ----------
// The scheduled Claude routines that draft previews, recaps and Tome Sports can't reach *.workers.dev
// from their sandbox, but they can query D1 through the Cloudflare connector. So on every cron tick the
// Worker writes the exact JSON these endpoints return into the tome-routine-data database (binding
// ROUTINE_DB): projections for today and tomorrow (US Central) per in-season league, and the record
// summary as of yesterday and today. The Worker runs exactly as before without the binding.
// Schema: dashboards/routine-data/migrations/0001_init.sql.
const MIRROR_TZ = "America/Chicago";
// Months (1-12) when a league can have games; outside them the mirror skips it to save BALLDONTLIE calls.
const MIRROR_MONTHS = { nba: [10, 11, 12, 1, 2, 3, 4, 5, 6], nfl: [8, 9, 10, 11, 12, 1, 2], wnba: [5, 6, 7, 8, 9, 10] };
function centralDate(ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: MIRROR_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
function addDays(date, n) { return new Date(new Date(date + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10); }
// Drop the per-segment ledgers (every card ever graded) so the row stays well under D1's 2 MB value limit.
function compactRecordSummary(body) {
  for (const L of Object.values(body.leagues || {})) for (const seg of L.segments || []) delete seg.ledger;
  return body;
}
async function mirrorFeed(env, feed, league, forDate, res, transform) {
  const now = new Date().toISOString();
  const text = await res.text();
  if (res.status !== 200) {
    // Keep the last good row; record the failure next to it (or create a row that holds only the error).
    await env.ROUTINE_DB.prepare(
      `INSERT INTO feed_snapshots (feed, league, for_date, captured_at, status, body, last_error, last_error_at)
       VALUES (?1, ?2, ?3, ?4, ?5, '{}', ?6, ?4)
       ON CONFLICT (feed, league, for_date) DO UPDATE SET last_error = excluded.last_error, last_error_at = excluded.last_error_at`
    ).bind(feed, league, forDate, now, res.status, `${res.status}: ${text.slice(0, 500)}`).run();
    return { feed, league, forDate, ok: false, status: res.status };
  }
  let body = JSON.parse(text);
  if (transform) body = transform(body);
  const out = JSON.stringify(body);
  if (out.length > 1.9e6) throw new Error(`${feed} ${league} ${forDate}: ${out.length} bytes is over the D1 value limit`);
  await env.ROUTINE_DB.prepare(
    `INSERT INTO feed_snapshots (feed, league, for_date, captured_at, status, body, last_error, last_error_at)
     VALUES (?1, ?2, ?3, ?4, 200, ?5, NULL, NULL)
     ON CONFLICT (feed, league, for_date) DO UPDATE SET captured_at = excluded.captured_at, status = 200, body = excluded.body, last_error = NULL, last_error_at = NULL`
  ).bind(feed, league, forDate, now, out).run();
  return { feed, league, forDate, ok: true, body, now };
}
async function mirrorProjectionGames(env, league, forDate, body, now) {
  const stmts = [env.ROUTINE_DB.prepare("DELETE FROM projection_games WHERE league = ?1 AND for_date = ?2").bind(league, forDate)];
  for (const g of body.games || []) {
    const L = g.lean || {}, m = g.market || {};
    stmts.push(env.ROUTINE_DB.prepare(
      `INSERT INTO projection_games (league, for_date, game_id, home, away, home_nick, away_nick, postseason,
         projected_spread_home, projected_total, market_spread_home, market_total, market_source,
         side, side_pick, side_edge, side_tier, total, total_pick, total_edge, total_tier, captured_at)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21,?22)`
    ).bind(league, forDate, String(g.game_id), g.home ?? null, g.away ?? null, g.home_nick ?? null, g.away_nick ?? null, g.postseason ? 1 : 0,
      g.projected_spread_home ?? null, g.projected_total ?? null, m.spread_home ?? null, m.total ?? null, m.source ?? null,
      L.side ?? null, L.side_pick ?? null, L.side_edge ?? null, L.side_tier ?? null, L.total ?? null, L.total_pick ?? null, L.total_edge ?? null, L.total_tier ?? null, now));
  }
  await env.ROUTINE_DB.batch(stmts);
}
// Both numbers as they stood before tip-off, for judging the injury adjustment later. The main mirror keeps refreshing through
// the night, when the injury list already reflects who sat out. A game that has started keeps its last row from before.
async function mirrorInjuryTest(env, date, body) {
  const old = await env.ROUTINE_DB.prepare("SELECT body FROM feed_snapshots WHERE feed = 'lines.injury_test' AND league = 'nba' AND for_date = ?1").bind(date).first();
  const games = old ? JSON.parse(old.body).games || {} : {};
  let changed = 0;
  for (const g of body.games || []) {
    const w = g.injuries?.with_injuries;
    if (!w || g.injuries.started) continue;
    games[`${g.away}@${g.home}`] = { at: g.injuries.as_of, line: g.market ? [g.market.spread_home, g.market.total] : null, ours: [g.projected_spread_home, g.projected_total], with_injuries: [w.projected_spread_home, w.projected_total],
      out: [...g.injuries.home.players.map((p) => [g.home, p.name, p.status, p.points]), ...g.injuries.away.players.map((p) => [g.away, p.name, p.status, p.points])] };
    changed++;
  }
  if (changed) await mirrorFeed(env, "lines.injury_test", "nba", date, new Response(JSON.stringify({ games })));
}
async function mirrorToD1(env) {
  const today = centralDate(Date.now()), tomorrow = addDays(today, 1), yesterday = addDays(today, -1);
  const month = parseInt(today.slice(5, 7), 10);
  const results = [];
  const step = async (fn) => { try { results.push(await fn()); } catch (e) { results.push({ ok: false, error: e.message }); } };
  for (const league of Object.keys(LEAGUE)) {
    if (!MIRROR_MONTHS[league].includes(month)) continue;
    for (const date of [today, tomorrow]) await step(async () => {
      const res = await handleProjection(new URL(`https://tome-lines/api/lines/projection?league=${league}&date=${date}`), env);
      const r = await mirrorFeed(env, "lines.projection", league, date, res);
      if (r.ok) await mirrorProjectionGames(env, league, date, r.body, r.now);
      if (r.ok && league === "nba") { try { await mirrorInjuryTest(env, date, r.body); } catch (e) { /* a test copy must never hold up the numbers */ } }
      return { feed: r.feed, league, date, ok: r.ok, status: r.status, games: r.body?.games?.length,
        ...(r.ok ? { no_line: (r.body.games || []).filter((g) => !/^\w+:draftkings/.test(g.market?.source || "")).length } : {}),
        ...(/^unavailable|last saved/.test(r.body?.market_source || "") ? { market_error: r.body.market_source } : {}) };
    });
  }
  for (const asof of [yesterday, today]) await step(async () => {
    const res = await handleRecordSummary(new URL(`https://tome-lines/api/lines/record/summary?asof=${asof}`), env);
    const r = await mirrorFeed(env, "lines.record_summary", "", asof, res, compactRecordSummary);
    return { feed: r.feed, asof, ok: r.ok, status: r.status };
  });
  const ok = results.every((r) => r.ok);
  await env.ROUTINE_DB.prepare("INSERT OR REPLACE INTO mirror_runs (worker, ran_at, ok, detail) VALUES ('tome-lines', ?1, ?2, ?3)")
    .bind(new Date().toISOString(), ok ? 1 : 0, JSON.stringify(results.map(({ body, now, ...r }) => r))).run();
  return { ok, results };
}

export default {
  // Nightly: cache yesterday's and today's market pages for every league so closes and trends fill themselves.
  async scheduled(event, env) {
    if (event.cron === "10 6 * * *") {
      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      for (const league of Object.keys(SBR)) for (const d of [yesterday, today]) { try { await fetchMarket(env, league, d); } catch (e) { /* SBR hiccup; the next run catches up */ } }
    }
    // Every cron, including the nightly one: pick up previews published since the last pass.
    try { await runIngest(env, 48); } catch (e) { await env.LINES_KV.put("ingest:last", JSON.stringify({ at: new Date().toISOString(), error: e.message })); }
    // Finals for cards the nightly pass read too early (late games), so the ledger and the mirror below see them graded.
    try { await refreshPendingMarkets(env); } catch (e) { /* the next hourly run retries */ }
    // Yesterday's box scores, for the injury adjustment.
    if (cfg(env, "nba").injuries !== "off" && MIRROR_MONTHS.nba.includes(new Date().getUTCMonth() + 1)) for (const run of [updateBoxTotals, updateRosters]) { try { await run(env); } catch (e) { await env.LINES_KV.put("boxes:last_error", JSON.stringify({ at: new Date().toISOString(), step: run.name, error: e.message })); } }
    // Then copy today's numbers into D1 for the drafting routines (after ingest, so new cards are graded).
    if (env.ROUTINE_DB) { try { await mirrorToD1(env); } catch (e) { await env.LINES_KV.put("d1mirror:last", JSON.stringify({ at: new Date().toISOString(), error: e.message })); } }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return json({});
    try {
      if (url.pathname === "/health") {
        const ing = await env.LINES_KV.get("ingest:last", "json");
        const problems = [];
        if (!env.BEEHIIV_API_KEY || !env.BEEHIIV_PUBLICATION_ID) problems.push("ingest: Beehiiv secrets not set");
        else if (!ing) problems.push("ingest: never ran");
        else { if (ing.error) problems.push(`ingest: ${ing.error}`); if (ing.unparsed) problems.push(`ingest: ${ing.unparsed} card(s) did not parse`); if (Date.now() - new Date(ing.at).getTime() > 3 * 36e5) problems.push("ingest: last run more than 3h ago"); }
        if (cfg(env, "nba").injuries === "on" && MIRROR_MONTHS.nba.includes(new Date().getUTCMonth() + 1)) { const i = await loadInjuries(env, etDate(new Date().toISOString())); if (i.problem) problems.push(`injuries: ${i.problem}`); }
        return json({ ok: !problems.length, leagues: Object.keys(LEAGUE), configured: !!env.BALLDONTLIE_API_KEY, ingest: ing ? { at: ing.at, posts: ing.posts?.length || 0, logged: ing.logged, unparsed: ing.unparsed, error: ing.error } : null, problems });
      }
      if (url.pathname === "/api/lines/ingest/status") return json((await env.LINES_KV.get("ingest:last", "json")) || { never: true });
      if (url.pathname === "/api/lines/ingest" && request.method === "POST") return isAdmin(request, env) ? json(await runIngest(env, parseInt(url.searchParams.get("hours") || "48", 10), parseInt(url.searchParams.get("limit") || "12", 10))) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/mirror" && request.method === "POST") return isAdmin(request, env) ? (env.ROUTINE_DB ? json(await mirrorToD1(env)) : json({ error: "ROUTINE_DB binding not set" }, 503)) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/ratings") return await handleRatings(url, env);
      if (url.pathname === "/api/lines/projection") return await handleProjection(url, env);
      if (url.pathname === "/api/lines/record") return await handleRecord(url, env);
      if (url.pathname === "/api/lines/record/summary") return await handleRecordSummary(url, env);
      if (url.pathname === "/api/lines/market") return await handleMarket(url, env);
      if (url.pathname === "/api/lines/trends") return await handleTrends(url, env);
      if (url.pathname === "/api/lines/market/refresh" && request.method === "POST") return isAdmin(request, env) ? json({ refreshed: await refreshPendingMarkets(env, Math.min(400, parseInt(url.searchParams.get("days") || "10", 10) || 10)) }) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/market/backfill" && request.method === "POST") return isAdmin(request, env) ? await handleBackfill(url, env) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/pick" && request.method === "POST") return isAdmin(request, env) ? await handlePick(request, env) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/close" && request.method === "POST") return isAdmin(request, env) ? await handleClose(request, env) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/pick/delete" && request.method === "POST") return isAdmin(request, env) ? await handleDeletePick(request, env) : json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/lines/void" && request.method === "POST") return isAdmin(request, env) ? await handleVoid(request, env) : json({ error: "unauthorized" }, 401);
      return new Response("tome-lines", { status: 200 });
    } catch (e) {
      return json({ error: e.message }, 502);
    }
  },
};
