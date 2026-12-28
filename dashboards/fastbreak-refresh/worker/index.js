// tome-fastbreak-refresh
// Scheduled Worker: pulls live BALLDONTLIE data, builds the Fast Break dashboard
// payload (schedule tiles, per-objective Proj/YTD/L10 + color tiers, auto-
// weighted Ovr Rank), and caches it in KV for the public-facing tome-fastbreak
// Worker (and the GitHub Pages frontend) to serve. Also owns the objectives
// schedule (viewable by anyone, editable only with the admin password).
//
// LEAGUES: WNBA and NBA both run through the same live pipeline; everything
// league-specific (API base, score/status field shapes, season numbering,
// run window, KV keys) lives in the LEAGUES table below. NBA Historic is a
// separate simulated pipeline in ./historic.js.
//
// RUN model: objectives/games/badge info are scheduled per calendar date
// across a multi-day "Run" per league (WNBA Run 11: Sept 17-24, 2026; NBA
// Run 1: Oct 20-26, 2026). Each date carries a separate Classic objective set
// and Pro objective set (Pro also carries an optional Top Shot badge/set
// name). Rotowire projections are uploaded once per league/date and shared
// by Classic and Pro (a player's projected PTS doesn't depend on the mode).
//
// RESUMABLE DAY BUILD: a full NBA slate can be 10-15 games = 300-450 active
// players, which is ~80 BALLDONTLIE calls -- well past the Cloudflare Free
// plan's 50-subrequests-per-invocation ceiling. Instead of dropping players
// to fit (the old behavior), each (league, date) build is persisted in KV as
// it goes and resumed by the next request or cron tick until every player
// is loaded. The finished snapshot is published under its own KV key and
// served (fresh for DAY_CACHE_FRESH_MS) to every viewer without re-fetching,
// so on-demand page loads are cheap and no player is ever silently cut.

import {
  simulateHistoricDay,
  buildHistoricDashboard,
  seedHistoric,
  seedHistoricRP,
  getCurrentHistoricDay,
  setCurrentHistoricDay,
  upsertHistoricObjectivesDay,
  getHistoricStatus,
} from "./historic.js";
import { normalizeName } from "../../shared/names.js";
import { HISTORIC_AUTO_CRON, HISTORIC_RESULTS_PREFIX, runHistoricAutoTick, ingestContest, fetchSchedule, historicAutoStatus, syncRunSlates, ensureRunDaySlate, runBackfillStep, backfillStatus } from "./historic-auto.js";
import { dayTable, historicExport, historicResults, toCSV, exportMarkdown, HISTORIC_PRICE_HEADER, HISTORIC_TIER_HEADER } from "./exports.js";

const BDL_ROOT = "https://api.balldontlie.io";
const PLAYER_CHUNK_SIZE = 10; // per_page max is 100, so 10 players * 10 games/player = 100 rows
const MAX_SUBREQUESTS = 45; // stay under Cloudflare Free plan's 50 subrequests/invocation ceiling
const RECENT_GAMES_MAX_PAGES = 5; // safety cap on pagination (500 games) to bound subrequest cost
const YTD_MAX_PAGES = 6; // safety cap on season-long game-id pagination for YTD
const DAY_CACHE_FRESH_MS = 30 * 60 * 1000; // a finished day snapshot is served as-is for 30 min
const PAST_DAY_CACHE_FRESH_MS = 6 * 60 * 60 * 1000; // a past date's finals don't move: 6 hours
const FUTURE_DAY_CACHE_FRESH_MS = 3 * 60 * 60 * 1000; // a future run date only changes as today's stats do: 3 hours
// Bump when a build-time fix (e.g. the All-Star game filter) must invalidate
// every snapshot already in KV: snapshots carrying an older schema are
// treated as stale and rebuilt by the cron / next admin read.
const SNAPSHOT_SCHEMA = 6; // 3: postseason PITP query; 4: shot zones; 5: playoff PITP from play-by-play; 6: current-season-only L10 window
// Early season: until a player has this many games THIS season, his L10 is
// exactly his YTD (current-season games only). Reaching back into last season
// mixed in other teams' games for traded players and stale form for everyone.
const L10_MIN_SEASON_GAMES = 10;
// Ranking: Proj is always the pure Rotowire number (never adjusted). Within each
// objective a player's rank by Proj is blended with his rank by L10: the L10 rank
// gets RANK_L10_WEIGHT of the blended rank (Rotowire's rank keeps the rest), scaled
// down while L10 rests on fewer than RANK_L10_FULL_GAMES games. YTD never enters
// the ranking. PITP is skipped (its Proj already IS the L10). A player with no
// Rotowire row gets L10 as Proj only if he has no injury-report status (not Out,
// not questionable).
const RANK_L10_WEIGHT = 0.2;
const RANK_L10_FULL_GAMES = 10;
const WARM_DAYS_AHEAD = 8; // cron pre-builds up to this many upcoming run dates so public reads never build
const ET_TZ = "America/New_York";

// -- Leagues --------------------------------------------------------------------
// Everything that differs between the two live BALLDONTLIE leagues. Add a
// league here (and in the frontend's MODES table) to bring another one online.
const LEAGUES = {
  WNBA: {
    key: "WNBA",
    base: `${BDL_ROOT}/wnba/v1`,
    statsPath: "/player_stats",
    advancedUrl: `${BDL_ROOT}/wnba/v1/player_game_advanced_stats`,
    // The advanced endpoint returns regular-season rows unless asked for the
    // playoffs, so postseason game ids are queried separately with this.
    advancedPostseasonQs: "season_type=playoffs",
    // Per-game advanced rows (PITP) don't exist for WNBA playoff games (probe,
    // Oct 21 2026: zero rows under every filter; playoff games also use a
    // different id range). Season shot zones DO have a playoffs split, so a
    // playoff night falls back to per-game paint scoring from there.
    shotLocationsUrl: `${BDL_ROOT}/wnba/v1/player_shot_locations`,
    // ...and the shot-zone playoffs split is empty too (probe, Oct 21). What
    // DOES cover playoff games is play-by-play: every made shot has a type
    // ("Driving Layup Shot", "Layup Shot Putback") and often a distance, so
    // PITP per playoff game is computed from it (see pbpPaintPoints).
    pbpPitp: true,
    // Run 11: the post-World-Cup regular-season finish, Day 1 = Sept 17 through
    // Day 8 = Sept 24, 2026 (inclusive). Playoffs (Sept 27+) will be a new run.
    // Finals: only game days get a tab; Day N = index in runDates (the off days
    // between games are skipped). Dates per the 2026 WNBA Finals schedule:
    // G1 Oct 17, G2 Oct 19, G3 Oct 21 (moved up from Oct 22), G4 Oct 24, G5 Oct 26, G6 Oct 29, G7 Oct 31 (if necessary).
    run: {
      label: "Finals",
      start: "2026-10-17",
      end: "2026-10-31",
      runDates: ["2026-10-17", "2026-10-19", "2026-10-21", "2026-10-24", "2026-10-26", "2026-10-29", "2026-10-31"],
    },
    // Cron refreshes only run while a league is in season (playoffs included).
    seasonActive: { start: "2026-05-01", end: "2026-11-03" },
    // How far back to look for a team's last 10 completed games. WNBA plays
    // roughly every other day, so 45 days comfortably covers 10 games + byes.
    recentLookbackDays: 45,
    // BALLDONTLIE numbers a WNBA season by its calendar year.
    seasonFor: (dateStr) => Number(dateStr.slice(0, 4)),
    homeScore: (g) => (typeof g.home_score === "number" ? g.home_score : null),
    awayScore: (g) => (typeof g.away_score === "number" ? g.away_score : null),
    // Live-confirmed: WNBA uses "pre" / "in" / "post".
    status: (g) => (g.status === "post" || g.status === "in" || g.status === "pre" ? g.status : "pre"),
    minutesPerGame: 40,
    keys: {
      latest: "fastbreak:latest",
      fulldata: "fastbreak:fulldata",
      fulldataBuild: "fastbreak:fulldata:build",
      dayPrefix: "fastbreak:day:",
    },
    noGamesNote: "No WNBA games scheduled on this date.",
  },
  NBA: {
    key: "NBA",
    base: `${BDL_ROOT}/v1`,
    statsPath: "/stats",
    // v2 advanced stats carries points_paint (flat, top-level). GOAT tier.
    advancedUrl: `${BDL_ROOT}/nba/v2/stats/advanced`,
    advancedPostseasonQs: "postseason=true",
    // Runs for the 2026-27 season, in order. Day N = index in runDates.
    // Run 1 was Oct 20 - Nov 1; Run 2 Nov 2 - 15 (no games Nov 3).
    // Run 3 is confirmed: Nov 16 - 29, no games Thanksgiving (Nov 26).
    // Run 4 is confirmed: Nov 30 - Dec 13, no games Dec 9 (13 game days).
    // Run 5 is confirmed: Dec 14 - 27, no games Christmas Eve (13 game days).
    // Run 6 is confirmed: Dec 28 - Jan 10, games every day (14 game days).
    // Runs 7-9 are PROJECTED until Top Shot publishes them: back-to-back runs
    // of 13 game days each from Jan 11 to Feb 18, the last day before the
    // All-Star break (Feb 19-21, 2027), with games every day. Replace a
    // projected run with Top Shot's real dates (and drop projected: true) as
    // each one is announced.
    runs: [
      { label: "Run 2", start: "2026-11-02", end: "2026-11-15", runDates: ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"] },
      { label: "Run 3", start: "2026-11-16", end: "2026-11-29", runDates: ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27", "2026-11-28", "2026-11-29"] },
      { label: "Run 4", start: "2026-11-30", end: "2026-12-13", runDates: ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"] },
      { label: "Run 5", start: "2026-12-14", end: "2026-12-27", runDates: ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-25", "2026-12-26", "2026-12-27"] },
      { label: "Run 6", start: "2026-12-28", end: "2027-01-10", runDates: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"] },
      { label: "Run 7", start: "2027-01-11", end: "2027-01-23", projected: true, runDates: ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15", "2027-01-16", "2027-01-17", "2027-01-18", "2027-01-19", "2027-01-20", "2027-01-21", "2027-01-22", "2027-01-23"] },
      { label: "Run 8", start: "2027-01-24", end: "2027-02-05", projected: true, runDates: ["2027-01-24", "2027-01-25", "2027-01-26", "2027-01-27", "2027-01-28", "2027-01-29", "2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02", "2027-02-03", "2027-02-04", "2027-02-05"] },
      { label: "Run 9", start: "2027-02-06", end: "2027-02-18", projected: true, runDates: ["2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13", "2027-02-14", "2027-02-15", "2027-02-16", "2027-02-17", "2027-02-18"] },
    ],
    // The current run: the first one that hasn't ended yet (ET), else the last.
    get run() {
      return currentRunOf(this.runs);
    },
    seasonActive: { start: "2026-10-15", end: "2027-06-30" },
    // L10 never reaches back into last season (see L10_MIN_SEASON_GAMES), so
    // the recent window only needs to hold 10 games: 45 days is plenty.
    recentLookbackDays: 45,
    // BALLDONTLIE numbers an NBA season by its starting year: 2026 = 2026-27.
    seasonFor: (dateStr) => {
      const y = Number(dateStr.slice(0, 4));
      const m = Number(dateStr.slice(5, 7));
      return m >= 8 ? y : y - 1;
    },
    homeScore: (g) => (typeof g.home_team_score === "number" ? g.home_team_score : null),
    awayScore: (g) => (typeof g.visitor_team_score === "number" ? g.visitor_team_score : null),
    // NBA status is a display string ("Final", "1st Qtr", "7:00 pm ET", ...)
    // plus a newer status_state field. Normalize to the WNBA vocabulary.
    status: (g) => {
      const st = String(g.status_state || "").toLowerCase();
      if (st === "final" || st === "post") return "post";
      if (st === "in" || st === "in_progress" || st === "live") return "in";
      if (st === "pre" || st === "scheduled") return "pre";
      const s = String(g.status || "");
      if (/^final/i.test(s)) return "post";
      if (typeof g.period === "number" && g.period > 0) return "in";
      return "pre";
    },
    minutesPerGame: 48,
    keys: {
      latest: "fastbreak:nba:latest",
      fulldata: "fastbreak:nba:fulldata",
      fulldataBuild: "fastbreak:nba:fulldata:build",
      dayPrefix: "fastbreak:nba:day:",
    },
    noGamesNote: "No NBA games scheduled on this date.",
  },
};
const SUPPORTED_LEAGUES = Object.keys(LEAGUES);
const DEFAULT_LEAGUE = "WNBA";
const SUPPORTED_MODES = ["Classic", "Pro"];

function leagueConfig(league) {
  return LEAGUES[league] || LEAGUES[DEFAULT_LEAGUE];
}

function runHasDate(run, dateStr) {
  if (Array.isArray(run.runDates) && run.runDates.length) return run.runDates.includes(dateStr);
  return dateStr >= run.start && dateStr <= run.end;
}

function currentRunOf(runs, today = todayStr()) {
  return runs.find((r) => r.end >= today) || runs[runs.length - 1];
}

// The first game day of any run on or after `today`, or null after the last run.
function nextRunDay(league, today = todayStr()) {
  const cfg = leagueConfig(league);
  for (const r of Array.isArray(cfg.runs) ? cfg.runs : [cfg.run]) {
    const d = (r.runDates || []).find((x) => x >= today);
    if (d) return d;
  }
  return null;
}

// The run a date belongs to (a game day in its list, else the run whose
// window covers it, e.g. an off day); falls back to the current run.
function runForDate(league, dateStr) {
  const cfg = leagueConfig(league);
  if (!Array.isArray(cfg.runs)) return cfg.run;
  return cfg.runs.find((r) => runHasDate(r, dateStr)) || cfg.runs.find((r) => dateStr >= r.start && dateStr <= r.end) || cfg.run;
}

function dayNumberForDate(league, dateStr) {
  const run = runForDate(league, dateStr);
  const rd = run.runDates;
  if (Array.isArray(rd) && rd.length) {
    const i = rd.indexOf(dateStr);
    return i >= 0 ? i + 1 : null; // off day between games: no day number
  }
  const start = new Date(`${run.start}T00:00:00Z`);
  const d = new Date(`${dateStr}T00:00:00Z`);
  return Math.round((d - start) / 86400000) + 1;
}

function isWithinRun(league, dateStr) {
  const cfg = leagueConfig(league);
  return (Array.isArray(cfg.runs) ? cfg.runs : [cfg.run]).some((r) => runHasDate(r, dateStr));
}

function isSeasonActive(league, dateStr) {
  const s = leagueConfig(league).seasonActive;
  return dateStr >= s.start && dateStr <= s.end;
}

// -- Objective -> stat field mapping ------------------------------------------
// Fields read from the slim per-game rows this Worker stores in its day
// cache (see slimStatRow / slimAdvRow). `source: "stats"` rows come from the
// box-score endpoint; `source: "advanced"` rows come from the advanced-stats
// endpoint (needed for PITP, which isn't a standard box-score stat).
const STAT_FIELD_MAP = {
  PTS: { source: "stats", field: (s) => s.pts, label: "PTS" },
  REB: { source: "stats", field: (s) => s.reb, label: "REB" },
  AST: { source: "stats", field: (s) => s.ast, label: "AST" },
  STL: { source: "stats", field: (s) => s.stl, label: "STL" },
  BLK: { source: "stats", field: (s) => s.blk, label: "BLK" },
  TOV: { source: "stats", field: (s) => s.turnover, label: "TOV" },
  FGM: { source: "stats", field: (s) => s.fgm, label: "FGM" },
  FGA: { source: "stats", field: (s) => s.fga, label: "FGA" },
  "3PM": { source: "stats", field: (s) => s.fg3m, label: "3PM" },
  "3PA": { source: "stats", field: (s) => s.fg3a, label: "3PA" },
  FTM: { source: "stats", field: (s) => s.ftm, label: "FTM" },
  FTA: { source: "stats", field: (s) => s.fta, label: "FTA" },
  OREB: { source: "stats", field: (s) => s.oreb, label: "OREB" },
  PITP: { source: "advanced", field: (a) => a.pitp, label: "PITP" },
};
const BOX_STAT_KEYS = ["pts", "reb", "ast", "stl", "blk", "turnover", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta", "oreb"];

// Defaults when a date in the run has no admin-set objectives yet.
const DEFAULT_OBJECTIVES = {
  Classic: [{ stat: "PTS", label: "PTS", dailyTeamTarget: 80 }],
  Pro: [{ stat: "PTS", label: "PTS", dailyTeamTarget: 80 }],
};

// -- BALLDONTLIE plumbing ---------------------------------------------------------

function bdlHeaders(env) {
  return { Authorization: env.BALLDONTLIE_API_KEY };
}

async function bdlFetch(url, env) {
  const res = await fetch(url, { headers: bdlHeaders(env) });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw new Error(`BALLDONTLIE ${url.replace(BDL_ROOT, "")} failed: ${res.status} | body=${bodyText.slice(0, 200)}`);
  }
  return res.json();
}

function leagueFetch(cfg, path, env) {
  return bdlFetch(`${cfg.base}${path}`, env);
}

// -- Dates (Eastern Time, via Intl -- handles the EDT/EST switch) ----------------

function etDateStr(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ET_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function etHour(d = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ET_TZ, hour: "numeric", hour12: false }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value);
  return h === 24 ? 0 : h;
}

// "Today" for every build is the ET calendar date, not UTC -- a 9pm CT cron
// tick is already "tomorrow" in UTC and used to build the wrong day.
function todayStr() {
  return etDateStr(new Date());
}

function addDaysStr(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// A game's real ET calendar date from its tip-off datetime. A plain
// YYYY-MM-DD (NBA's `date` field, which is already the ET calendar date) is
// returned as-is rather than being parsed as UTC midnight (which would shift
// it to the previous ET day). Returns null when nothing parseable exists.
function etDateStrForGame(g) {
  const iso = g.datetime || g.date;
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return etDateStr(d);
}

// BUG FIX (verified live 2026-08-22): BALLDONTLIE's `dates[]=` filter buckets
// WNBA games by the UTC calendar date of their actual tip-off time, not by
// the Run's ET calendar date, so a 9-10pm ET game surfaces under the next
// UTC date. Fix: query both UTC dates a full ET day can straddle, then keep
// only games whose real ET calendar date equals dateStr. Applied to both
// leagues -- for NBA (whose `date` is already ET) it is a harmless no-op.
async function getGamesForDate(cfg, dateStr, env) {
  const nextDateStr = addDaysStr(dateStr, 1);
  const [dataA, dataB] = await Promise.all([
    leagueFetch(cfg, `/games?dates[]=${dateStr}&per_page=100`, env),
    leagueFetch(cfg, `/games?dates[]=${nextDateStr}&per_page=100`, env),
  ]);
  const seen = new Set();
  const games = [];
  for (const g of dataA.data || []) {
    if (seen.has(g.id) || isExhibitionGame(g)) continue;
    seen.add(g.id);
    const etDate = etDateStrForGame(g);
    if (etDate == null || etDate === dateStr) games.push(g);
  }
  for (const g of dataB.data || []) {
    if (seen.has(g.id) || isExhibitionGame(g)) continue;
    seen.add(g.id);
    const etDate = etDateStrForGame(g);
    if (etDate === dateStr) games.push(g);
  }
  return games.map((g) => slimGame(cfg, g));
}

// BALLDONTLIE lists the All-Star Game in the regular games feed with
// exhibition squads as the teams (WNBA 2026: "TEAM COOP" / "TEAM SPOON";
// NBA uses "Team LeBron"-style names too). Left in, they leak into every
// player's L10/YTD window and into Full Data's team list (the "17 teams"
// bug). Drop any game where either side isn't a real franchise.
// Expansion teams can arrive from BALLDONTLIE with no conference set (Portland
// Fire and Toronto Tempo in 2026); never treat a real franchise as an exhibition side.
const REAL_TEAM_ABBRS = new Set([
  "ATL", "CHI", "CON", "DAL", "GSV", "GS", "IND", "LAS", "LA", "LVA", "LV", "MIN",
  "NYL", "NY", "PHO", "PHX", "POR", "SEA", "TOR", "WAS", "WSH",
]);

function isExhibitionGame(g) {
  const teams = [g.home_team, g.visitor_team].filter(Boolean);
  for (const t of teams) {
    const full = String(t.full_name || "").trim().toUpperCase();
    const abbr = String(t.abbreviation || "").trim().toUpperCase();
    // "TEAM COOP" / "TEAM SPOON" (WNBA 2026), "Team LeBron" (NBA) -- a full
    // name that IS "Team <captain>" with nothing else (real franchises are
    // "<City> <Nickname>", never "Team ...").
    if (/^TEAM [A-Z.'-]+$/.test(full)) return true;
    if (full.includes("ALL-STAR") || full.includes("ALL STAR") || full.includes("RISING STARS")) return true;
    if (abbr === "COOP" || abbr === "SPO" || abbr === "SPOON") return true;
    // A team object that carries a conference field but no value is a
    // made-up squad (every real WNBA/NBA team is East or West).
  }
  return false;
}

// One league-neutral shape for a game, so nothing downstream needs to know
// about home_score vs home_team_score or "post" vs "Final".
function slimGame(cfg, g) {
  return {
    id: g.id,
    date: g.date || null,
    datetime: g.datetime || null,
    season: g.season ?? null,
    status: cfg.status(g),
    homeId: g.home_team?.id ?? null,
    homeAbbr: g.home_team?.abbreviation || "",
    homeName: g.home_team?.full_name || "",
    awayId: g.visitor_team?.id ?? null,
    awayAbbr: g.visitor_team?.abbreviation || "",
    awayName: g.visitor_team?.full_name || "",
    homeScore: cfg.homeScore(g),
    awayScore: cfg.awayScore(g),
    postseason: g.postseason === true,
  };
}

async function getTeamRosters(cfg, teamIds, env) {
  // Live-confirmed: plain /players returns every player EVER on a team,
  // oldest-first. /players/active returns only currently active players.
  // A 15-game NBA slate is 30 teams * ~17 = ~500 active players, so follow
  // the cursor (capped) instead of trusting one page of 100.
  const qs = teamIds.map((id) => `team_ids[]=${id}`).join("&");
  let players = [];
  let cursor = null;
  let requestsUsed = 0;
  for (let page = 0; page < 6; page++) {
    const cursorQs = cursor != null ? `&cursor=${cursor}` : "";
    const data = await leagueFetch(cfg, `/players/active?${qs}&per_page=100${cursorQs}`, env);
    requestsUsed += 1;
    const pageData = data.data || [];
    players = players.concat(pageData);
    const nextCursor = data.meta?.next_cursor;
    // Follow the cursor whenever one is returned (short pages can still have more behind them).
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  // Safety net: any requested team with zero players is fetched on its own.
  const have = new Set(players.map((p) => p.team?.id).filter((id) => id != null));
  for (const id of teamIds) {
    if (have.has(id)) continue;
    const solo = await leagueFetch(cfg, `/players/active?team_ids[]=${id}&per_page=100`, env);
    requestsUsed += 1;
    players = players.concat(solo.data || []);
  }
  return { players, requestsUsed };
}

// Current injury reports for the teams playing today (ALL-STAR tier). Fails
// soft (empty list) rather than breaking the whole build.
async function getInjuriesForTeams(cfg, teamIds, env) {
  const qs = teamIds.map((id) => `team_ids[]=${id}`).join("&");
  try {
    const data = await leagueFetch(cfg, `/player_injuries?${qs}&per_page=100`, env);
    return (data.data || []).map((inj) => ({
      playerId: inj.player?.id ?? null,
      status: inj.status || null,
      note: inj.description || inj.comment || inj.return_date || null,
    }));
  } catch (err) {
    console.error(`player_injuries fetch failed (continuing without injury data): ${err.message}`);
    return [];
  }
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// Games in a date window for a set of teams (or leaguewide when teamIds is
// empty). Live-confirmed: returns OLDEST-FIRST and caps at per_page=100, so
// follow meta.next_cursor (capped at maxPages) and sort ourselves.
async function getGamesInWindow(cfg, teamIds, env, { startStr, endStr, maxPages }) {
  const teamQs = teamIds.map((id) => `team_ids[]=${id}`).join("&");
  let games = [];
  let cursor = null;
  let requestsUsed = 0;
  let truncated = false;

  for (let page = 0; page < maxPages; page++) {
    const cursorQs = cursor != null ? `&cursor=${cursor}` : "";
    const data = await leagueFetch(
      cfg,
      `/games?${teamQs ? teamQs + "&" : ""}start_date=${startStr}&end_date=${endStr}&per_page=100${cursorQs}`,
      env
    );
    requestsUsed += 1;
    const rawPage = data.data || [];
    const pageData = rawPage.filter((g) => !isExhibitionGame(g)).map((g) => slimGame(cfg, g));
    games = games.concat(pageData);
    const nextCursor = data.meta?.next_cursor;
    if (!nextCursor || rawPage.length < 100) {
      cursor = null;
      break;
    }
    cursor = nextCursor;
    if (page === maxPages - 1) truncated = true;
  }

  return { games, requestsUsed, truncated };
}

function gameSortDate(g) {
  return new Date(g.datetime || g.date || 0);
}

// Group by team, sort each team's completed games by date descending, take the
// most recent `n` per team.
// Recent-games window: never earlier than the current season's start.
function recentWindowStart(cfg, today, season) {
  const back = addDaysStr(today, -cfg.recentLookbackDays);
  const start = seasonStartStr(cfg, season);
  return back > start ? back : start;
}

function pickLastNGameIdsPerTeam(games, teamIds, n) {
  const byTeam = new Map(teamIds.map((id) => [id, []]));
  for (const g of games) {
    if (g.status !== "post") continue;
    if (g.homeId != null && byTeam.has(g.homeId)) byTeam.get(g.homeId).push(g);
    if (g.awayId != null && byTeam.has(g.awayId)) byTeam.get(g.awayId).push(g);
  }
  const gameIds = new Set();
  for (const [, teamGames] of byTeam) {
    teamGames.sort((a, b) => gameSortDate(b) - gameSortDate(a));
    for (const g of teamGames.slice(0, n)) gameIds.add(g.id);
  }
  return gameIds;
}

function buildQs(parts) {
  return parts.filter(Boolean).join("&");
}

function seasonsQs(seasons) {
  return [...new Set(seasons.filter((s) => s != null))].map((s) => `seasons[]=${s}`).join("&");
}

// Both stat endpoints return rows OLDEST-FIRST and cap at per_page=100. An
// L10-scoped query (10 players x 10 games) always fits one page; a season-
// scoped (YTD) query does not once teams pass 10 games, so it follows the
// cursor up to `maxPages` (see YTD_STAT_PAGES_PER_CHUNK). Returns
// { rows, requestsUsed, truncated }.
async function fetchStatPages(url, env, { maxPages }) {
  let rows = [];
  let cursor = null;
  let requestsUsed = 0;
  let truncated = false;
  for (let page = 0; page < maxPages; page++) {
    const cursorQs = cursor != null ? `&cursor=${cursor}` : "";
    const data = await bdlFetch(`${url}${cursorQs}`, env);
    requestsUsed += 1;
    const pageData = data.data || [];
    rows = rows.concat(pageData);
    const nextCursor = data.meta?.next_cursor;
    if (!nextCursor || pageData.length < 100) break;
    cursor = nextCursor;
    if (page === maxPages - 1) truncated = true;
  }
  return { rows, requestsUsed, truncated };
}

function getStatsForChunk(cfg, playerIds, seasons, gameIds, env, { maxPages = 1 } = {}) {
  const playerQs = playerIds.map((id) => `player_ids[]=${id}`).join("&");
  const gameQs = [...gameIds].map((id) => `game_ids[]=${id}`).join("&");
  const qs = buildQs([playerQs, seasonsQs(seasons), gameQs, "per_page=100"]);
  return fetchStatPages(`${cfg.base}${cfg.statsPath}?${qs}`, env, { maxPages });
}

function getAdvancedForChunk(cfg, playerIds, seasons, gameIds, env, { maxPages = 1, postseason = false } = {}) {
  const playerQs = playerIds.map((id) => `player_ids[]=${id}`).join("&");
  const gameQs = [...gameIds].map((id) => `game_ids[]=${id}`).join("&");
  // period=0 = full game, avoids duplicate rows from quarter-level breakdowns.
  const qs = buildQs([playerQs, seasonsQs(seasons), gameQs, "period=0", "per_page=100", postseason ? cfg.advancedPostseasonQs || "" : ""]);
  return fetchStatPages(`${cfg.advancedUrl}?${qs}`, env, { maxPages });
}

// -- Playoff PITP from play-by-play ---------------------------------------------
// A made 2 counts as a paint basket when its play type is an at-rim shot
// (layup, dunk, tip, putback, hook, finger roll, alley-oop) or its text puts
// it within 8 feet. Jumpers past 8 feet don't count even when "driving".
// Approximate: the API has no shot coordinates, so a 9-foot shot inside the
// lane is missed and a 7-foot baseline jumper is counted.
const PAINT_TYPE_RE = /layup|dunk|tip|putback|hook|finger roll|alley/i;
const PBP_PITP_PREFIX = "fastbreak:pbppitp:";

function pbpPaintPoints(plays) {
  const byName = {};
  for (const pl of plays) {
    if (!pl.scoring_play || pl.score_value !== 2) continue;
    const text = String(pl.text || "");
    const at = text.indexOf(" makes ");
    if (at <= 0) continue;
    const name = normalizeName(text.slice(0, at));
    const dist = text.match(/(\d+)-foot/);
    const feet = dist ? Number(dist[1]) : null;
    const atRim = PAINT_TYPE_RE.test(pl.type || "") || PAINT_TYPE_RE.test(text);
    const inPaint = feet != null ? feet <= 8 : atRim;
    if (!inPaint) continue;
    byName[name] = (byName[name] || 0) + 2;
  }
  return byName;
}

// Per-game paint points, cached in KV forever (a final game never changes).
async function loadPbpPitp(cfg, env, gameId) {
  const key = `${PBP_PITP_PREFIX}${cfg.key}:${gameId}`;
  const cached = await loadJSON(env, key);
  if (cached) return { data: cached, fetched: false };
  const d = await leagueFetch(cfg, `/plays?game_id=${gameId}`, env);
  const plays = d.data || [];
  const data = { byName: pbpPaintPoints(plays), plays: plays.length };
  if (plays.length) await saveJSON(env, key, data);
  return { data, fetched: true };
}

// Playoff points in the paint per game, per player, from season shot zones
// (restricted area + in-the-paint non-RA field goals made x 2). Approximate:
// shot zones count field goals only, which is also what PITP counts.
async function getPlayoffPaintPerGame(cfg, teamIds, season, env) {
  const teamQs = teamIds.map((id) => `team_ids[]=${id}`).join("&");
  const url = `${cfg.shotLocationsUrl}?season=${season}&season_type=playoffs&per_mode=per_game&per_page=100&${teamQs}`;
  const res = await fetchStatPages(url, env, { maxPages: 2 });
  const byPlayer = {};
  for (const row of res.rows) {
    const pid = row.player?.id ?? row.player_id;
    const zones = row.stats?.shot_zones || row.shot_zones || {};
    let fgm = 0;
    let found = false;
    for (const [zone, z] of Object.entries(zones)) {
      if (!/restricted|paint/i.test(zone) || /non_?paint|outside/i.test(zone)) continue;
      if (typeof z?.fgm === "number") { fgm += z.fgm; found = true; }
    }
    if (pid != null && found) byPlayer[pid] = round1(fgm * 2);
  }
  return { byPlayer, requestsUsed: res.requestsUsed, rows: res.rows.length };
}

// Pages allowed per YTD-scoped stats query per 10-player chunk: 3 pages = 300
// rows = 10 players x 30 games. Past that (deep into an NBA season) YTD is
// best-effort from the earliest games in the window and the payload says so.
const YTD_STAT_PAGES_PER_CHUNK = 3;

// Slim per-game rows stored in the day cache. Keeping only the numbers we
// use keeps a 450-player NBA day well under KV's value size limit.
function slimStatRow(row) {
  const out = {
    gid: row.game?.id ?? row.game_id,
    date: row.game?.date || null,
  };
  for (const k of BOX_STAT_KEYS) out[k] = typeof row[k] === "number" ? row[k] : null;
  return out;
}

function slimAdvRow(row) {
  // WNBA: stats.misc.points_paint. NBA v2: flat points_paint.
  const pitp = row.points_paint ?? row.stats?.misc?.points_paint ?? row.misc?.points_paint;
  return {
    gid: row.game?.id ?? row.game_id,
    date: row.game?.date || null,
    pitp: typeof pitp === "number" ? pitp : null,
  };
}

function average(nums) {
  const clean = nums.filter((n) => typeof n === "number" && !Number.isNaN(n));
  if (!clean.length) return null;
  return clean.reduce((a, b) => a + b, 0) / clean.length;
}

function round1(n) {
  return n == null ? null : Math.round(n * 10) / 10;
}

// Defensive: sort a player's rows by game date descending and cap at `n`
// before averaging, never trusting API default ordering.
function lastNByDate(lines, n) {
  return [...lines].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, n);
}

// -- Full Data (leaguewide L10/YTD for every active player) -------------------
// Resumes across scheduled ticks, persisting progress in KV, and only
// replaces the published cache once a full pass finishes. Per league.
const FULLDATA_REBUILD_INTERVAL_MS = 20 * 60 * 60 * 1000; // rebuild roughly once/day
const FULLDATA_ROSTER_MAX_PAGES = 6; // 6 * 100 = room for an NBA-sized active pool
const FULLDATA_STAT_CODES = Object.keys(STAT_FIELD_MAP).filter((code) => STAT_FIELD_MAP[code].source === "stats");
const TEAM_BOX_CODES = ["REB", "OREB", "AST", "STL", "BLK", "TOV", "FGM", "FGA", "3PM", "3PA"];

async function getAllActivePlayers(cfg, env, { maxPages }) {
  let players = [];
  let cursor = null;
  let requestsUsed = 0;
  let truncated = false;

  for (let page = 0; page < maxPages; page++) {
    const cursorQs = cursor != null ? `&cursor=${cursor}` : "";
    const data = await leagueFetch(cfg, `/players/active?per_page=100${cursorQs}`, env);
    requestsUsed += 1;
    const pageData = data.data || [];
    players = players.concat(pageData);
    const nextCursor = data.meta?.next_cursor;
    if (!nextCursor || pageData.length < 100) {
      cursor = null;
      break;
    }
    cursor = nextCursor;
    if (page === maxPages - 1) truncated = true;
  }

  return { players, requestsUsed, truncated };
}

// Each team's PPG/PAPG from completed games in the window -- no extra calls.
function computeTeamScoring(games) {
  const byTeam = new Map();
  for (const g of games) {
    if (g.status !== "post") continue;
    if (typeof g.homeScore !== "number" || typeof g.awayScore !== "number") continue;
    if (g.homeId != null) {
      if (!byTeam.has(g.homeId)) byTeam.set(g.homeId, { abbr: g.homeAbbr, name: g.homeName, ptsFor: [], ptsAgainst: [] });
      byTeam.get(g.homeId).ptsFor.push(g.homeScore);
      byTeam.get(g.homeId).ptsAgainst.push(g.awayScore);
    }
    if (g.awayId != null) {
      if (!byTeam.has(g.awayId)) byTeam.set(g.awayId, { abbr: g.awayAbbr, name: g.awayName, ptsFor: [], ptsAgainst: [] });
      byTeam.get(g.awayId).ptsFor.push(g.awayScore);
      byTeam.get(g.awayId).ptsAgainst.push(g.homeScore);
    }
  }
  const result = {};
  for (const [, t] of byTeam) {
    result[t.abbr] = {
      team: t.name,
      gamesPlayed: t.ptsFor.length,
      ppg: round1(average(t.ptsFor)),
      papg: round1(average(t.ptsAgainst)),
    };
  }
  return result;
}

async function loadJSON(env, key, fallback = null) {
  const raw = await env.FASTBREAK_KV.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function saveJSON(env, key, value) {
  await env.FASTBREAK_KV.put(key, JSON.stringify(value));
}

async function advanceFullDataBuild(env, league, budget) {
  const cfg = leagueConfig(league);
  if (budget < 4) return { advanced: false, reason: "budget too small this tick" };

  let state = await loadJSON(env, cfg.keys.fulldataBuild);
  let used = 0;

  const isStale = state?.status === "done" && (state.schema !== SNAPSHOT_SCHEMA || Date.now() - (state.finishedAt || 0) > FULLDATA_REBUILD_INTERVAL_MS);
  const needsFreshStart = !state || state.status !== "building";

  if (needsFreshStart) {
    if (state?.status === "done" && !isStale) {
      return { advanced: false, reason: "last build is still fresh" };
    }

    const setupCeiling = FULLDATA_ROSTER_MAX_PAGES + RECENT_GAMES_MAX_PAGES + YTD_MAX_PAGES;
    if (budget < setupCeiling) {
      return { advanced: false, reason: `budget too small to start a fresh build (need ~${setupCeiling})` };
    }

    const rosterResult = await getAllActivePlayers(cfg, env, { maxPages: FULLDATA_ROSTER_MAX_PAGES });
    used += rosterResult.requestsUsed;

    const today = todayStr();
    const season = cfg.seasonFor(today);
    const recentResult = await getGamesInWindow(cfg, [], env, {
      startStr: recentWindowStart(cfg, today, season),
      endStr: today,
      maxPages: RECENT_GAMES_MAX_PAGES,
    });
    used += recentResult.requestsUsed;

    const ytdResult = await getGamesInWindow(cfg, [], env, {
      startStr: seasonStartStr(cfg, season),
      endStr: today,
      maxPages: YTD_MAX_PAGES,
    });
    used += ytdResult.requestsUsed;

    const teamIds = [...new Set(rosterResult.players.map((p) => p.team?.id).filter((id) => id != null))];
    const last10GameIds = [...pickLastNGameIdsPerTeam(recentResult.games.filter((g) => g.season == null || g.season === season), teamIds, 10)];
    const ytdGameIds = [...new Set(ytdResult.games.filter((g) => g.status === "post").map((g) => g.id))];
    const teamScoring = computeTeamScoring(ytdResult.games);
    const seasons = [...new Set([...recentResult.games, ...ytdResult.games].map((g) => g.season).filter((s) => s != null))];

    const rosterById = {};
    for (const p of rosterResult.players) {
      rosterById[p.id] = { id: p.id, name: `${p.first_name} ${p.last_name}`, team: p.team?.abbreviation || "" };
    }
    const playerIds = Object.keys(rosterById).map(Number);

    state = {
      status: "building",
      schema: SNAPSHOT_SCHEMA,
      league,
      season,
      seasons: seasons.length ? seasons : [season],
      startedAt: Date.now(),
      rosterById,
      last10GameIds,
      ytdGameIds,
      teamScoring,
      pendingChunks: chunk(playerIds, PLAYER_CHUNK_SIZE),
      results: {},
      teamBoxSums: {},
      truncatedRoster: rosterResult.truncated,
      truncatedRecent: recentResult.truncated,
      truncatedYtd: ytdResult.truncated,
    };
  }

  const remaining = budget - used;
  const last10Set = new Set(state.last10GameIds);
  const ytdSet = new Set(state.ytdGameIds);
  // Early in a season YTD is a subset of L10, so one query covers both.
  const ytdIsSubset = [...ytdSet].every((id) => last10Set.has(id));
  const perChunk = ytdIsSubset ? 1 : 1 + YTD_STAT_PAGES_PER_CHUNK;
  const chunksThisTick = Math.max(0, Math.floor(remaining / perChunk));

  let processedChunks = 0;
  while (processedChunks < chunksThisTick && state.pendingChunks.length > 0) {
    const c = state.pendingChunks.shift();
    const recentRes = await getStatsForChunk(cfg, c, state.seasons, last10Set, env);
    used += recentRes.requestsUsed;
    const recentStats = recentRes.rows.map((r) => ({ pid: r.player?.id, ...slimStatRow(r) }));
    let ytdStats = [];
    if (!ytdIsSubset) {
      const ytdRes = await getStatsForChunk(cfg, c, state.seasons, ytdSet, env, { maxPages: YTD_STAT_PAGES_PER_CHUNK });
      used += ytdRes.requestsUsed;
      if (ytdRes.truncated) state.truncatedYtdStats = true;
      ytdStats = ytdRes.rows.map((r) => ({ pid: r.player?.id, ...slimStatRow(r) }));
    }

    const byPlayer = new Map();
    for (const row of [...recentStats, ...ytdStats]) {
      if (!byPlayer.has(row.pid)) byPlayer.set(row.pid, new Map());
      byPlayer.get(row.pid).set(row.gid, row);
    }

    for (const pid of c) {
      const player = state.rosterById[pid];
      if (!player) continue;
      const rows = [...(byPlayer.get(pid)?.values() || [])];
      const ytdRows = rows.filter((r) => ytdSet.has(r.gid));
      const l10Rows = ytdRows.length < L10_MIN_SEASON_GAMES ? ytdRows : lastNByDate(rows.filter((r) => last10Set.has(r.gid)), 10);
      const stats = {};
      for (const code of FULLDATA_STAT_CODES) {
        const def = STAT_FIELD_MAP[code];
        const valueOf = (row) => {
          const v = def.field(row);
          return typeof v === "number" ? v : null;
        };
        stats[code] = {
          l10: round1(average(l10Rows.map(valueOf))),
          ytd: round1(average(ytdRows.map(valueOf))),
          gamesPlayedL10: l10Rows.length,
        };
      }
      state.results[pid] = { id: pid, name: player.name, team: player.team, stats };

      if (player.team) {
        if (!state.teamBoxSums[player.team]) {
          state.teamBoxSums[player.team] = { REB: 0, OREB: 0, AST: 0, STL: 0, BLK: 0, TOV: 0, FGM: 0, FGA: 0, "3PM": 0, "3PA": 0 };
        }
        const sums = state.teamBoxSums[player.team];
        for (const code of TEAM_BOX_CODES) {
          const def = STAT_FIELD_MAP[code];
          for (const row of ytdRows) {
            const v = def.field(row);
            if (typeof v === "number") sums[code] += v;
          }
        }
      }
    }

    processedChunks += 1;
  }

  const finished = state.pendingChunks.length === 0;
  if (finished) {
    const players = Object.values(state.results).sort((a, b) => a.name.localeCompare(b.name));

    const teamsDetail = {};
    for (const [abbr, scoring] of Object.entries(state.teamScoring)) {
      const sums = state.teamBoxSums[abbr] || { REB: 0, OREB: 0, AST: 0, STL: 0, BLK: 0, TOV: 0, FGM: 0, FGA: 0, "3PM": 0, "3PA": 0 };
      const gp = scoring.gamesPlayed || 0;
      const perGame = (code) => (gp > 0 ? round1(sums[code] / gp) : null);
      teamsDetail[abbr] = {
        team: scoring.team,
        gamesPlayed: gp,
        ppg: scoring.ppg,
        papg: scoring.papg,
        reb: perGame("REB"),
        oreb: perGame("OREB"),
        ast: perGame("AST"),
        stl: perGame("STL"),
        blk: perGame("BLK"),
        tov: perGame("TOV"),
        fgm: perGame("FGM"),
        fga: perGame("FGA"),
        fgPct: sums.FGA > 0 ? round1((sums.FGM / sums.FGA) * 100) : null,
        fg3m: perGame("3PM"),
        fg3a: perGame("3PA"),
        fg3Pct: sums["3PA"] > 0 ? round1((sums["3PM"] / sums["3PA"]) * 100) : null,
      };
    }

    const payload = {
      dashboard_name: "Fast Break Full Data",
      league,
      season: state.season,
      generated_at: new Date().toISOString(),
      statCodes: FULLDATA_STAT_CODES,
      teams: state.teamScoring,
      teamsDetail,
      players,
      note:
        `Leaguewide L10/YTD for every active ${league} player across all Fast Break-relevant box-score stats. PITP is intentionally excluded here (it lives under a separate advanced-stats endpoint) to stay within the BALLDONTLIE subrequest budget across the full roster. Until a player has 10 games this season, L10 equals YTD; YTD is the current season only. Team PPG/PAPG are computed directly from this season's final scores.` +
        (state.truncatedRoster ? " NOTE: roster pagination hit its safety cap; some players may be missing." : "") +
        (state.truncatedRecent || state.truncatedYtd ? " NOTE: league game-window pagination hit its safety cap; some players' windows may be incomplete." : "") +
        (state.truncatedYtdStats ? " NOTE: YTD for some players is based on the earliest games of the season only (stat pagination cap)." : ""),
    };
    await saveJSON(env, cfg.keys.fulldata, payload);
    state = { status: "done", league, finishedAt: Date.now() };
  }

  await saveJSON(env, cfg.keys.fulldataBuild, state);
  return { advanced: true, finished, chunksProcessed: processedChunks, subrequestsUsed: used };
}

// The first calendar day of a numbered season, for YTD windows. NBA seasons
// start in the fall of their numbering year; WNBA seasons are one calendar year.
function seasonStartStr(cfg, season) {
  return cfg.key === "NBA" ? `${season}-09-01` : `${season}-01-01`;
}

// -- Objectives schedule (admin-managed, stored in KV) ------------------------
// Shape: { [league]: { [date]: { objectives: { Classic: [...], Pro: [...] },
//   badgeSetName, projections: { [stat]: { [normalizedName]: {name, value} } } } } }
// Objectives are per mode; projections are per league/date (shared by
// Classic and Pro -- a player's projected PTS doesn't depend on the mode).

const OBJECTIVES_KV_KEY = "fastbreak:objectives";

async function loadObjectivesSchedule(env) {
  return (await loadJSON(env, OBJECTIVES_KV_KEY, {})) || {};
}

function validateObjectives(objectives) {
  if (!Array.isArray(objectives) || objectives.length < 1 || objectives.length > 2) {
    throw new Error("objectives must be an array of 1 or 2 entries");
  }
  for (const o of objectives) {
    if (!o.stat || !STAT_FIELD_MAP[o.stat]) {
      throw new Error(`unknown stat code: ${o.stat}`);
    }
    if (typeof o.dailyTeamTarget !== "number" || o.dailyTeamTarget <= 0) {
      throw new Error(`dailyTeamTarget must be a positive number for ${o.stat}`);
    }
  }
}

function validateLeague(league) {
  if (!SUPPORTED_LEAGUES.includes(league)) throw new Error(`league must be one of ${SUPPORTED_LEAGUES.join(", ")}`);
}

// Auto-computed weighting: for a 2-objective day, the objective with FEWER
// players projected at >=100% of their per-player target gets the HIGHER
// weight. A single-objective day is always weight 1.
function computeAutoWeights(objectives, playerBase) {
  if (objectives.length === 1) {
    return [{ ...objectives[0], weight: 1 }];
  }
  const total = playerBase.length || 1;
  const fractions = objectives.map((o) => {
    const hit = playerBase.filter((p) => {
      const tier = p.objectives[o.stat]?.colorProj;
      return tier === "dark-green" || tier === "light-green";
    }).length;
    return hit / total;
  });
  const epsilon = 1 / (2 * total);
  const raw = fractions.map((f) => 1 / Math.max(f, epsilon));
  const sum = raw[0] + raw[1];
  return objectives.map((o, i) => ({ ...o, weight: raw[i] / sum, _hitFraction: fractions[i] }));
}

// -- Projections (manual, Rotowire-sourced where available) ------------------
// PITP is the one confirmed exception -- Rotowire doesn't project it, so it
// always falls back to the L10 average. Every other stat with no uploaded
// override shows Proj as TBD rather than silently defaulting to L10.
function normalizePlayerName(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Matching key between an uploaded projection and a slate player. Rotowire and
// BALLDONTLIE disagree on accents ("Nikola Jokić" / "Nikola Jokic"), periods
// ("P.J." / "PJ") and suffixes ("Jaren Jackson Jr." / "Jaren Jackson"), so
// the key folds all three. Dropping the suffix is safe here: a projection is
// for tonight's slate, and no father/son pair is active on the same night.
const PROJ_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);
function projectionKey(name) {
  const parts = normalizeName(name).split(" ").filter(Boolean);
  while (parts.length > 1 && PROJ_SUFFIXES.has(parts[parts.length - 1])) parts.pop();
  return parts.join(" ");
}
// Re-keys a stored projection map (stored under the old lowercase key) by
// projectionKey, so uploads made before this fix match too.
function rekeyProjections(values) {
  const out = {};
  for (const [k, v] of Object.entries(values || {})) out[projectionKey(v?.name || k)] = v;
  return out;
}

async function upsertProjections(env, { league, date, stat, projections }) {
  validateLeague(league);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw new Error("date must be YYYY-MM-DD");
  if (!stat || !STAT_FIELD_MAP[stat]) throw new Error(`unknown stat code: ${stat}`);
  if (!Array.isArray(projections) || !projections.length) {
    throw new Error("projections must be a non-empty array of {name, value}");
  }
  const values = {};
  for (const p of projections) {
    if (!p || !p.name || typeof p.value !== "number" || Number.isNaN(p.value)) {
      throw new Error(`each projection needs a name and a numeric value (got ${JSON.stringify(p)})`);
    }
    values[normalizePlayerName(p.name)] = { name: p.name, value: p.value };
  }

  const schedule = await loadObjectivesSchedule(env);
  if (!schedule[league]) schedule[league] = {};
  if (!schedule[league][date]) schedule[league][date] = { objectives: {} };
  if (!schedule[league][date].projections) schedule[league][date].projections = {};
  schedule[league][date].projections[stat] = values;
  await saveJSON(env, OBJECTIVES_KV_KEY, schedule);
  return schedule;
}

function projectionsForDate(schedule, league, date, stat) {
  return schedule?.[league]?.[date]?.projections?.[stat] || null;
}

// -- Pulled projections (D1) ---------------------------------------------------
// The RotoWire pull writes rows into the PROJECTIONS_DB D1 database (table
// `projections`, see migrations/0001_projections.sql), so projections can be
// loaded without the admin password. Only the night's objective stats are
// pulled. At render time those rows overlay the manual KV uploads for the
// same league/date/stat, name by name: a pulled value wins, and a manual
// upload still covers any player the pull didn't include. No binding, or a
// failed query, means KV only, exactly as before.
async function loadPulledProjections(env, league, date) {
  if (!env.PROJECTIONS_DB) return null;
  try {
    const { results } = await env.PROJECTIONS_DB
      .prepare("SELECT stat, name, value FROM projections WHERE league = ?1 AND date = ?2")
      .bind(league, date)
      .all();
    const byStat = {};
    for (const row of results || []) {
      const value = Number(row.value);
      if (!row.name || !STAT_FIELD_MAP[row.stat] || !Number.isFinite(value)) continue;
      if (!byStat[row.stat]) byStat[row.stat] = {};
      byStat[row.stat][normalizePlayerName(row.name)] = { name: String(row.name), value };
    }
    return byStat;
  } catch (err) {
    console.error(`pulled projections lookup failed for ${league} ${date} (using KV only):`, err.message);
    return null;
  }
}

// Pure: returns a copy of `schedule` with `pulled` ({ [stat]: { [key]: {name, value} } })
// overlaid on that league/date's projections. Never mutates the input, so the
// merged view can't be written back to KV by accident.
function mergePulledProjections(schedule, league, date, pulled) {
  if (!pulled || !Object.keys(pulled).length) return schedule;
  const leagueSched = schedule?.[league] || {};
  const day = leagueSched[date] || { objectives: {} };
  const projections = { ...(day.projections || {}) };
  for (const [stat, values] of Object.entries(pulled)) {
    projections[stat] = { ...(projections[stat] || {}), ...values };
  }
  return { ...schedule, [league]: { ...leagueSched, [date]: { ...day, projections } } };
}

async function withPulledProjections(env, schedule, league, date) {
  return mergePulledProjections(schedule, league, date, await loadPulledProjections(env, league, date));
}

async function upsertObjectivesDay(env, { league, date, mode, objectives, badgeSetName, proSets, proSeason, proBadge }) {
  validateLeague(league);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw new Error("date must be YYYY-MM-DD");
  if (!SUPPORTED_MODES.includes(mode)) throw new Error(`mode must be one of ${SUPPORTED_MODES.join(", ")}`);
  validateObjectives(objectives);

  const schedule = await loadObjectivesSchedule(env);
  if (!schedule[league]) schedule[league] = {};
  const existing = schedule[league][date] || {};
  const existingObjectives = existing.objectives || {};
  const cleanObjectives = objectives.map(({ stat, label, dailyTeamTarget }) => ({
    stat,
    label: label || stat,
    dailyTeamTarget,
  }));
  schedule[league][date] = {
    ...existing,
    objectives: { ...existingObjectives, [mode]: cleanObjectives },
    badgeSetName: mode === "Pro" && badgeSetName ? badgeSetName : existing.badgeSetName || null,
  };
  // Pro-night eligibility inputs (Pro saves only; a Classic save leaves them alone).
  // Sent as undefined = keep, "" / [] = clear.
  if (mode === "Pro") {
    if (proSets !== undefined) schedule[league][date].proSets = parseProSets(proSets);
    if (proSeason !== undefined) {
      const season = String(proSeason || "").trim();
      if (season && !/^\d{4}(-\d{2})?$/.test(season)) throw new Error("proSeason must look like 2026-27 (NBA) or 2026 (WNBA)");
      schedule[league][date].proSeason = season || null;
    }
    if (proBadge !== undefined) schedule[league][date].proBadge = String(proBadge || "").trim().toLowerCase() || null;
  }
  await saveJSON(env, OBJECTIVES_KV_KEY, schedule);
  return schedule;
}

function objectivesForDate(schedule, league, date, mode) {
  const entry = schedule?.[league]?.[date];
  const list = entry?.objectives?.[mode];
  if (list && list.length) return list.map((o) => ({ ...o }));
  return DEFAULT_OBJECTIVES[mode].map((o) => ({ ...o }));
}

function badgeSetNameForDate(schedule, league, date) {
  return schedule?.[league]?.[date]?.badgeSetName || null;
}

// -- Ranking + color tiers -----------------------------------------------------

// Standard competition ranking (1224-style).
function rankDescending(values) {
  const withValue = values.filter((v) => v.value != null);
  const withoutValue = values.filter((v) => v.value == null);
  withValue.sort((a, b) => b.value - a.value);

  const ranks = new Map();
  let rank = 0;
  let prevValue = null;
  withValue.forEach((v, i) => {
    if (prevValue === null || v.value !== prevValue) {
      rank = i + 1;
      prevValue = v.value;
    }
    ranks.set(v.id, rank);
  });
  const worstRank = withValue.length + 1;
  withoutValue.forEach((v) => ranks.set(v.id, worstRank));
  return ranks;
}

// >=125% dark green, >=100% light green, >=90% yellow, >=75% light yellow, else none.
function colorTier(value, perPlayerTarget) {
  if (value == null || !perPlayerTarget) return null;
  const pct = value / perPlayerTarget;
  if (pct >= 1.25) return "dark-green";
  if (pct >= 1.0) return "light-green";
  if (pct >= 0.9) return "yellow";
  if (pct >= 0.75) return "light-yellow";
  return null;
}

// -- Schedule tiles -------------------------------------------------------------

function formatGameTime(game) {
  if (game.status === "post") return "Final";
  if (game.status === "in") return "In Progress";
  const iso = game.datetime;
  if (!iso) return "TBD";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "TBD";
    const etStr = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: ET_TZ });
    const utcStr = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC", hour12: false });
    return `${etStr} ET (${utcStr} UTC)`;
  } catch {
    return "TBD";
  }
}

function buildScheduleTiles(games) {
  return games.map((g) => ({
    id: g.id,
    awayAbbr: g.awayAbbr,
    awayName: g.awayName,
    homeAbbr: g.homeAbbr,
    homeName: g.homeName,
    time: formatGameTime(g),
    status: g.status || "pre",
    awayScore: g.awayScore,
    homeScore: g.homeScore,
  }));
}

// L10 advanced team metrics (ORtg/DRtg/Pace/eFG%/TOV%/OREB%(est.)/record) for
// the day's playing teams, from data the build already holds -- zero extra
// BALLDONTLIE calls. Possessions estimated per game (FGA - OREB + TOV +
// 0.44*FTA). OREB% is approximated as OREB / (FGA - FGM) and labeled "(est.)".
// Pace is raw estimated possessions per game (not per-48/per-40).
function computeTeamAdvancedMetrics(teamIds, roster, statsByPlayer, recentGames, last10GameIds) {
  const result = {};
  const rosterByTeam = new Map();
  for (const p of roster) {
    const tid = p.teamId;
    if (tid == null) continue;
    if (!rosterByTeam.has(tid)) rosterByTeam.set(tid, []);
    rosterByTeam.get(tid).push(p.id);
  }

  for (const teamId of teamIds) {
    const teamGames = recentGames
      .filter((g) => g.status === "post" && last10GameIds.has(g.id) && (g.homeId === teamId || g.awayId === teamId))
      .sort((a, b) => gameSortDate(b) - gameSortDate(a))
      .slice(0, 10);

    if (teamGames.length === 0) continue;

    const abbr = teamGames[0].homeId === teamId ? teamGames[0].homeAbbr : teamGames[0].awayAbbr;
    const teamPlayerIds = rosterByTeam.get(teamId) || [];

    let sumTeamPts = 0;
    let sumOppPts = 0;
    let sumPoss = 0;
    let sumFGM = 0;
    let sumFGA = 0;
    let sumFG3M = 0;
    let sumOREB = 0;
    let sumTOV = 0;
    let wins = 0;
    let losses = 0;
    let gamesCounted = 0;

    for (const g of teamGames) {
      if (typeof g.homeScore !== "number" || typeof g.awayScore !== "number") continue;
      const isHome = g.homeId === teamId;
      const teamPts = isHome ? g.homeScore : g.awayScore;
      const oppPts = isHome ? g.awayScore : g.homeScore;

      let gFGM = 0;
      let gFGA = 0;
      let gFG3M = 0;
      let gOREB = 0;
      let gTOV = 0;
      let gFTA = 0;
      for (const pid of teamPlayerIds) {
        const row = statsByPlayer[pid]?.[g.id];
        if (!row) continue;
        if (typeof row.fgm === "number") gFGM += row.fgm;
        if (typeof row.fga === "number") gFGA += row.fga;
        if (typeof row.fg3m === "number") gFG3M += row.fg3m;
        if (typeof row.oreb === "number") gOREB += row.oreb;
        if (typeof row.turnover === "number") gTOV += row.turnover;
        if (typeof row.fta === "number") gFTA += row.fta;
      }
      const gPoss = gFGA - gOREB + gTOV + 0.44 * gFTA;

      sumTeamPts += teamPts;
      sumOppPts += oppPts;
      sumPoss += gPoss;
      sumFGM += gFGM;
      sumFGA += gFGA;
      sumFG3M += gFG3M;
      sumOREB += gOREB;
      sumTOV += gTOV;
      gamesCounted += 1;
      if (teamPts > oppPts) wins += 1;
      else if (teamPts < oppPts) losses += 1;
    }

    if (gamesCounted === 0) continue;

    const missedFG = sumFGA - sumFGM;
    result[abbr] = {
      gamesPlayed: gamesCounted,
      l10Ppg: round1(sumTeamPts / gamesCounted),
      l10Papg: round1(sumOppPts / gamesCounted),
      offRtg: sumPoss > 0 ? round1((100 * sumTeamPts) / sumPoss) : null,
      defRtg: sumPoss > 0 ? round1((100 * sumOppPts) / sumPoss) : null,
      pace: round1(sumPoss / gamesCounted),
      efgPct: sumFGA > 0 ? round1(((sumFGM + 0.5 * sumFG3M) / sumFGA) * 100) : null,
      tovPct: sumPoss > 0 ? round1((sumTOV / sumPoss) * 100) : null,
      orebPctEst: missedFG > 0 ? round1((sumOREB / missedFG) * 100) : null,
      record: `${wins}-${losses}`,
    };
  }

  return result;
}

// -- Day build (resumable, cached per league + date) ----------------------------
//
// KV keys (per league, see LEAGUES[].keys.dayPrefix):
//   <dayPrefix><date>         published, finished snapshot of raw inputs
//   <dayPrefix><date>:build   in-progress state (pending player chunks etc.)
//
// The snapshot holds league-neutral raw inputs (games, roster, injuries,
// slim per-game stat rows) rather than a rendered payload, so one snapshot
// serves both Classic and Pro -- the mode only changes which objectives are
// applied on top (renderDayPayload below), which is pure computation.

function dayKey(cfg, date) {
  return `${cfg.keys.dayPrefix}${date}`;
}
function dayBuildKey(cfg, date) {
  return `${cfg.keys.dayPrefix}${date}:build`;
}

// Does any mode's objective set for this date need the advanced endpoint?
// Decided once per snapshot so it can serve both modes.
function dateNeedsAdvanced(schedule, league, date) {
  return SUPPORTED_MODES.some((mode) =>
    objectivesForDate(schedule, league, date, mode).some((o) => STAT_FIELD_MAP[o.stat]?.source === "advanced")
  );
}

// BALLDONTLIE sometimes returns only a handful of players for a big slate on
// the first build. A "done" snapshot with fewer than MIN_PLAYERS_PER_TEAM
// players per team is treated as incomplete so the next tick rebuilds it.
const MIN_PLAYERS_PER_TEAM = 6;
function rosterLooksIncomplete(snapshot) {
  const teamCount = snapshot.teamIds?.length || 0;
  if (teamCount === 0) return false;
  return (snapshot.totalPlayers || 0) < teamCount * MIN_PLAYERS_PER_TEAM;
}

function snapshotIsFresh(snapshot, date) {
  if (!snapshot || snapshot.status !== "done") return false;
  if (snapshot.schema !== SNAPSHOT_SCHEMA) return false; // built before a data fix: rebuild
  if (rosterLooksIncomplete(snapshot)) return false;
  // Self-heal: a slate with a team that has no roster is partial, so never treat it as fresh.
  if (Array.isArray(snapshot.teamIds) && snapshot.teamIds.length) {
    const rostered = new Set((snapshot.roster || []).map((p) => p.teamId));
    if (snapshot.teamIds.some((id) => !rostered.has(id))) return false;
  }
  const age = Date.now() - (snapshot.finishedAt || 0);
  const today = todayStr();
  const ttl = date < today ? PAST_DAY_CACHE_FRESH_MS : date > today ? FUTURE_DAY_CACHE_FRESH_MS : DAY_CACHE_FRESH_MS;
  return age < ttl;
}

// Starts a fresh build state for (league, date): the day's games, both
// rosters, injuries, and the L10/YTD game-id windows. Costs ~5-15 calls.
async function startDayBuild(cfg, env, { date, schedule }) {
  let subrequests = 0;
  const today = todayStr();
  const games = await getGamesForDate(cfg, date, env);
  subrequests += 2;

  const teamIds = [...new Set(games.flatMap((g) => [g.homeId, g.awayId]).filter((id) => id != null))];
  const state = {
    status: "building",
    schema: SNAPSHOT_SCHEMA,
    league: cfg.key,
    date,
    startedAt: Date.now(),
    games,
    teamIds,
    roster: [],
    injuries: [],
    last10GameIds: [],
    ytdGameIds: [],
    seasons: [cfg.seasonFor(date)],
    recentGames: [],
    needsAdvanced: dateNeedsAdvanced(schedule, cfg.key, date),
    pendingChunks: [],
    stats: {},
    adv: {},
    truncatedRecent: false,
    truncatedYtd: false,
    subrequestsUsed: 0,
    totalPlayers: 0,
  };

  if (teamIds.length === 0) {
    state.subrequestsUsed = subrequests;
    return state;
  }

  const rosterResult = await getTeamRosters(cfg, teamIds, env);
  subrequests += rosterResult.requestsUsed;
  state.roster = rosterResult.players.map((p) => ({
    id: p.id,
    name: `${p.first_name} ${p.last_name}`,
    teamId: p.team?.id ?? null,
    team: p.team?.abbreviation || "",
  }));
  state.injuries = await getInjuriesForTeams(cfg, teamIds, env);
  subrequests += 1;

  // Last-10 / YTD windows are always computed relative to the REAL today
  // (current known form), regardless of which run date is being viewed.
  const season = cfg.seasonFor(today);
  // Current season only: oldest-first pagination over a window that reached
  // into last season filled the page with old games and cut off this
  // season's, which left YTD blank for many players.
  const recentResult = await getGamesInWindow(cfg, teamIds, env, {
    startStr: recentWindowStart(cfg, today, season),
    endStr: today,
    maxPages: RECENT_GAMES_MAX_PAGES,
  });
  subrequests += recentResult.requestsUsed;
  const last10GameIds = pickLastNGameIdsPerTeam(recentResult.games.filter((g) => g.season == null || g.season === season), teamIds, 10);

  const ytdResult = await getGamesInWindow(cfg, teamIds, env, {
    startStr: seasonStartStr(cfg, season),
    endStr: today,
    maxPages: YTD_MAX_PAGES,
  });
  subrequests += ytdResult.requestsUsed;
  const ytdGameIds = new Set(ytdResult.games.filter((g) => g.status === "post").map((g) => g.id));

  state.last10GameIds = [...last10GameIds];
  state.ytdGameIds = [...ytdGameIds];
  // Playoff game ids in either window: their advanced (PITP) rows need a
  // separate postseason query.
  state.postseasonGameIds = [...new Set([...recentResult.games, ...ytdResult.games].filter((g) => g.postseason).map((g) => g.id))];
  // Play-by-play PITP for every playoff game in the L10 window (fetched in
  // advanceDayBuild, one call per game, cached across days).
  if (state.needsAdvanced && cfg.pbpPitp) {
    const post = new Set(state.postseasonGameIds);
    state.pbpPending = state.last10GameIds.filter((id) => post.has(id));
    state.pbpPitp = {};
  }
  if (state.needsAdvanced && state.postseasonGameIds.length && cfg.shotLocationsUrl) {
    try {
      const pz = await getPlayoffPaintPerGame(cfg, teamIds, season, env);
      subrequests += pz.requestsUsed;
      state.playoffPitp = pz.byPlayer;
      state.playoffPitpRows = pz.rows;
    } catch (err) {
      subrequests += 1;
      state.playoffPitpError = err.message.slice(0, 160);
    }
  }
  state.seasons = [...new Set([season, ...recentResult.games.map((g) => g.season), ...ytdResult.games.map((g) => g.season)].filter((s) => s != null))];
  state.recentGames = recentResult.games.filter((g) => last10GameIds.has(g.id));
  state.truncatedRecent = recentResult.truncated;
  state.truncatedYtd = ytdResult.truncated;
  const playerIds = [...new Set(state.roster.map((p) => p.id))];
  state.totalPlayers = playerIds.length;
  state.pendingChunks = chunk(playerIds, PLAYER_CHUNK_SIZE);
  state.subrequestsUsed = subrequests;
  return state;
}

// Works through pending player chunks with the given call budget. Two
// narrower queries per chunk (L10-scoped, YTD-scoped) rather than one
// season-wide one, because the API returns rows OLDEST-FIRST and caps at 100
// per page -- see the 2026-08-21 bug note in the repo history. When YTD is a
// subset of L10 (early season), one query covers both.
async function advanceDayBuild(cfg, env, state, budget) {
  let used = 0;
  const last10Set = new Set(state.last10GameIds);
  const ytdSet = new Set(state.ytdGameIds);
  const ytdIsSubset = [...ytdSet].every((id) => last10Set.has(id));
  // Worst-case calls per chunk: L10 page + YTD pages, doubled when PITP needs
  // the advanced endpoint too. Early in a season YTD is a subset of L10, so
  // the YTD queries are skipped entirely.
  const postSet = new Set(state.postseasonGameIds || []);
  // Advanced calls per scope: one regular-season query, plus one postseason
  // query when the window holds playoff games.
  const advFactor = state.needsAdvanced ? (postSet.size ? 3 : 2) : 1;
  const perChunk = (ytdIsSubset ? 1 : 1 + YTD_STAT_PAGES_PER_CHUNK) * advFactor;

  // Playoff play-by-play first (cached games cost nothing).
  while ((state.pbpPending || []).length && used + 1 <= budget) {
    const gid = state.pbpPending[0];
    try {
      const { data, fetched } = await loadPbpPitp(cfg, env, gid);
      if (fetched) used += 1;
      state.pbpPitp[gid] = data.byName;
    } catch (err) {
      used += 1;
      state.pbpError = err.message.slice(0, 160);
    }
    state.pbpPending.shift();
  }

  while (state.pendingChunks.length > 0 && used + perChunk <= budget) {
    const c = state.pendingChunks[0];
    const scopes = ytdIsSubset ? [[last10Set, 1]] : [[last10Set, 1], [ytdSet, YTD_STAT_PAGES_PER_CHUNK]];
    for (const [scope, maxPages] of scopes) {
      const statRes = await getStatsForChunk(cfg, c, state.seasons, scope, env, { maxPages });
      used += statRes.requestsUsed;
      if (statRes.truncated) state.truncatedYtdStats = true;
      for (const r of statRes.rows) {
        const pid = r.player?.id ?? r.player_id;
        if (pid == null) continue;
        if (!state.stats[pid]) state.stats[pid] = {};
        const slim = slimStatRow(r);
        state.stats[pid][slim.gid] = slim;
      }
      if (state.needsAdvanced) {
        // Regular-season and playoff game ids are queried separately: the
        // advanced endpoint leaves playoff rows out unless asked for them,
        // which is why PITP L10/Proj went blank once the last 10 games were
        // all playoff games.
        const ids = [...scope];
        const parts = [
          { ids: ids.filter((id) => !postSet.has(id)), postseason: false },
          { ids: ids.filter((id) => postSet.has(id)), postseason: true },
        ];
        for (const part of parts) {
          if (!part.ids.length) continue;
          try {
            const advRes = await getAdvancedForChunk(cfg, c, state.seasons, new Set(part.ids), env, { maxPages, postseason: part.postseason });
            used += advRes.requestsUsed;
            for (const r of advRes.rows) {
              const pid = r.player?.id ?? r.player_id;
              if (pid == null) continue;
              if (!state.adv[pid]) state.adv[pid] = {};
              const slim = slimAdvRow(r);
              state.adv[pid][slim.gid] = slim;
            }
          } catch (err) {
            // PITP needs a higher BALLDONTLIE tier on the NBA side; fail soft
            // (PITP shows "--") rather than sinking the whole build.
            state.advancedError = `${part.postseason ? "postseason " : ""}${err.message}`;
            used += 1;
          }
        }
      }
    }
    state.pendingChunks.shift();
  }

  state.subrequestsUsed = (state.subrequestsUsed || 0) + used;
  if (state.pendingChunks.length === 0 && !(state.pbpPending || []).length) {
    state.status = "done";
    state.finishedAt = Date.now();
  }
  return used;
}

// Pure: turns a snapshot (finished or partial) plus the requested mode's
// objectives into the dashboard payload the frontend renders.
function renderDayPayload(cfg, snapshot, { mode, schedule, proElig = null }) {
  const league = cfg.key;
  const date = snapshot.date;
  const objectives = objectivesForDate(schedule, league, date, mode);
  const badgeSetName = mode === "Pro" ? badgeSetNameForDate(schedule, league, date) : null;
  const proDay = mode === "Pro" ? proConfigForDate(schedule, league, date) : null;
  const proEligibility = proDay ? (proElig?.status === "verified" ? "verified" : "unverified") : null;
  const building = snapshot.status !== "done";
  const loadedPlayers = snapshot.totalPlayers - snapshot.pendingChunks.reduce((n, c) => n + c.length, 0);

  const baseReturn = {
    dashboard_name: "Fast Break Dashboard",
    league,
    mode,
    date,
    dayNumber: dayNumberForDate(league, date),
    runLength: dayNumberForDate(league, runForDate(league, date).end),
    runLabel: runForDate(league, date).label,
    last_updated: todayStr(),
    objectives,
    badgeSetName,
    proSets: proDay?.sets || null,
    proSeason: proDay?.season || null,
    proBadge: proDay?.badge || null,
    proEligibility,
    proEligibilityReason: proDay && proEligibility !== "verified" ? proElig?.reason || "eligibility not fetched yet" : null,
    games: buildScheduleTiles(snapshot.games),
    building,
    progress: { loaded: loadedPlayers, total: snapshot.totalPlayers },
  };

  if (!snapshot.teamIds.length) {
    return { ...baseReturn, note: cfg.noGamesNote, players: [], teamAdvanced: {}, _generated_at: new Date(snapshot.finishedAt || snapshot.startedAt || Date.now()).toISOString() };
  }

  const opponentByTeam = new Map();
  for (const g of snapshot.games) {
    if (g.homeId != null) opponentByTeam.set(g.homeId, `vs ${g.awayAbbr}`);
    if (g.awayId != null) opponentByTeam.set(g.awayId, `@ ${g.homeAbbr}`);
  }
  const last10Set = new Set(snapshot.last10GameIds);
  const ytdSet = new Set(snapshot.ytdGameIds);
  const injuryByPlayerId = new Map(snapshot.injuries.map((inj) => [inj.playerId, inj]));
  const pendingIds = new Set(snapshot.pendingChunks.flat());

  const projectionOverrides = {};
  for (const obj of objectives) {
    projectionOverrides[obj.stat] = rekeyProjections(projectionsForDate(schedule, league, date, obj.stat) || {});
  }

  // IMPORTANT: pending players are still shown. The roster is fetched up
  // front; only their stats are pending, so they render with null/"--" values
  // (pendingStats: true) instead of vanishing from the dashboard mid-build.
  const playerBase = snapshot.roster
    .map((p) => {
      const nameKey = projectionKey(p.name);
      const objectiveValues = {};
      for (const obj of objectives) {
        const def = STAT_FIELD_MAP[obj.stat];
        const rowsByGame = (def.source === "advanced" ? snapshot.adv[p.id] : snapshot.stats[p.id]) || {};
        let lines = Object.values(rowsByGame);
        // PITP for playoff games the player appeared in, from play-by-play.
        if (obj.stat === "PITP" && snapshot.pbpPitp) {
          const have = new Set(lines.map((l) => l.gid));
          const nameKey = normalizeName(p.name);
          for (const [gidStr, byName] of Object.entries(snapshot.pbpPitp)) {
            const gid = Number(gidStr);
            if (have.has(gid)) continue;
            const box = snapshot.stats[p.id]?.[gid];
            const played = box && BOX_STAT_KEYS.some((k) => typeof box[k] === "number" && box[k] > 0);
            if (!played) continue;
            lines = lines.concat({ gid, date: box.date, pitp: byName[nameKey] || 0, src: "pbp" });
          }
        }
        const ytdLines = lines.filter((l) => ytdSet.has(l.gid));
        const l10Lines = ytdLines.length < L10_MIN_SEASON_GAMES ? ytdLines : lastNByDate(lines.filter((l) => last10Set.has(l.gid)), 10);
        const statValue = (line) => {
          const v = def.field(line);
          return typeof v === "number" ? v : null;
        };
        let l10 = round1(average(l10Lines.map(statValue)));
        const ytd = round1(average(ytdLines.map(statValue)));
        // Playoff night with no per-game PITP rows: use playoff per-game paint
        // scoring from shot zones as the L10 stand-in.
        let l10Source = null;
        if (obj.stat === "PITP" && l10 == null && snapshot.playoffPitp && snapshot.playoffPitp[p.id] != null) {
          l10 = snapshot.playoffPitp[p.id];
          l10Source = "playoff-shot-zones";
        }
        // Last resort on a playoff night: Proj falls back to the regular-season
        // PITP average (YTD) so the objective still ranks; L10 stays "--".
        const pitpYtdFallback = obj.stat === "PITP" && l10 == null && ytd != null && (snapshot.postseasonGameIds || []).length > 0;

        const override = projectionOverrides[obj.stat]?.[nameKey];
        let proj;
        let projSource;
        if (override != null) {
          proj = round1(override.value);
          projSource = "rotowire";
        } else if (obj.stat === "PITP") {
          proj = pitpYtdFallback ? ytd : l10;
          projSource = pitpYtdFallback ? "ytd-regular-fallback" : l10Source || "l10-fallback";
        } else if (Object.keys(projectionOverrides[obj.stat] || {}).length > 0 && l10 != null && !injuryByPlayerId.get(p.id)?.status) {
          // Rotowire was uploaded for this stat but has no row for a healthy player.
          proj = l10;
          projSource = "l10-fallback";
        } else {
          proj = null;
          projSource = "tbd";
        }

        const perPlayerTarget = obj.dailyTeamTarget / 5;
        objectiveValues[obj.stat] = {
          stat: obj.stat,
          label: obj.label || obj.stat,
          dailyTeamTarget: obj.dailyTeamTarget,
          perPlayerTarget: round1(perPlayerTarget),
          proj,
          projSource,
          ytd,
          l10,
          gamesPlayedL10: l10Lines.length,
          colorProj: colorTier(proj, perPlayerTarget),
          colorYtd: colorTier(ytd, perPlayerTarget),
          colorL10: colorTier(l10, perPlayerTarget),
        };
      }
      const injury = injuryByPlayerId.get(p.id);
      return {
        id: p.id,
        name: p.name,
        team: p.team,
        opp: opponentByTeam.get(p.teamId) || "",
        injuryStatus: injury?.status || null,
        injuryNote: injury?.note || null,
        objectives: objectiveValues,
        pendingStats: pendingIds.has(p.id),
      };
    });

  // Availability from the injury report: a player listed Out is shown but
  // never ranked (and doesn't count toward the auto-weights), so nobody
  // builds a lineup around someone who won't play. Day-to-day / questionable
  // players stay ranked but are flagged so the tier colours read as "at
  // risk" on the page.
  for (const p of playerBase) {
    const st = String(p.injuryStatus || "").toLowerCase();
    p.availability = st === "out" ? "out" : st ? "dtd" : null;
  }
  // Pro nights with a verified set list: players with no Moment in tonight's
  // sets get proEligible:false and are never ranked (they stay in the payload
  // so the page can reveal them behind "Show ineligible").
  if (proEligibility === "verified") stampProEligibility(playerBase, proElig);
  const rankable = playerBase.filter((p) => p.availability !== "out" && p.proEligible !== false);

  const weightedObjectives = computeAutoWeights(objectives, rankable);
  for (const p of playerBase) {
    for (const wo of weightedObjectives) {
      if (p.objectives[wo.stat]) p.objectives[wo.stat].weight = wo.weight;
    }
  }

  // Weighted Ovr Rank: rank within each objective by Proj (desc), combine
  // ranks by the day's auto-computed weights. Lower combined score = better.
  const rankMaps = weightedObjectives.map((obj) => {
    const projRanks = rankDescending(rankable.map((p) => ({ id: p.id, value: p.objectives[obj.stat].proj })));
    const l10Ranks = rankDescending(rankable.map((p) => ({ id: p.id, value: p.objectives[obj.stat].l10 })));
    const blended = new Map();
    for (const p of rankable) {
      const o = p.objectives[obj.stat];
      const pr = projRanks.get(p.id);
      const lr = l10Ranks.get(p.id);
      // No L10 (or PITP, where Proj is already L10): pure Rotowire rank.
      const w = obj.stat === "PITP" || o.l10 == null ? 0 : RANK_L10_WEIGHT * Math.min(1, (o.gamesPlayedL10 || 0) / RANK_L10_FULL_GAMES);
      o.projRank = pr;
      o.l10Rank = o.l10 == null ? null : lr;
      o.l10RankWeight = Math.round(w * 1000) / 1000;
      blended.set(p.id, (1 - w) * pr + w * lr);
    }
    return blended;
  });
  const combinedScores = rankable.map((p) => {
    const score = weightedObjectives.reduce((sum, obj, i) => sum + rankMaps[i].get(p.id) * obj.weight, 0);
    return { id: p.id, value: -score };
  });
  const ovrRankMap = rankDescending(combinedScores);
  const players = playerBase.map((p) => ({ ...p, ovrRank: p.availability === "out" || p.proEligible === false ? null : ovrRankMap.get(p.id) }));
  // Ranked players first (by rank), Out players at the bottom.
  players.sort((a, b) => (a.ovrRank ?? Infinity) - (b.ovrRank ?? Infinity));

  const teamAdvanced = computeTeamAdvancedMetrics(snapshot.teamIds, snapshot.roster, snapshot.stats, snapshot.recentGames, last10Set);

  const notes = [
    `Live BALLDONTLIE ${league} data. YTD/L10 always reflect current form (as of today), regardless of which run date is selected; until a player has 10 games this season, L10 equals his YTD (this season only). PITP (when an objective) comes from the advanced-stats endpoint and always uses the L10 average as Proj (Rotowire doesn't project it). Every other objective shows Proj as TBD until that date's Rotowire projections are uploaded for this league. Proj is always the Rotowire number itself. Ovr Rank blends each player's rank by Proj with his rank by L10 (L10 gets 20% of the blended rank, scaled down while L10 rests on fewer than 10 games; YTD never goes into the ranking), and a healthy player with no Rotowire row falls back to his L10 as Proj (Out / questionable players with no row stay TBD). Weight is auto-computed from the share of players projected to clear 100% of target -- the rarer objective carries more weight. Players listed Out on the injury report are shown but not ranked (Ovr Rank "OUT"); day-to-day players keep their rank and are flagged.`,
  ];
  for (const obj of weightedObjectives) {
    const overrides = projectionOverrides[obj.stat] || {};
    const overrideCount = Object.keys(overrides).length;
    if (overrideCount > 0) {
      const matched = playerBase.filter((p) => p.objectives[obj.stat]?.projSource === "rotowire").length;
      notes.push(`${obj.stat}: ${overrideCount} uploaded Rotowire projection(s), ${matched} matched a player on this slate.`);
      const slateKeys = new Set(playerBase.map((p) => projectionKey(p.name)));
      const unmatched = Object.entries(overrides).filter(([k]) => !slateKeys.has(k)).map(([, v]) => v?.name).filter(Boolean);
      if (unmatched.length) notes.push(`${obj.stat} projections with no player on this slate (check spelling): ${unmatched.slice(0, 15).join(", ")}${unmatched.length > 15 ? ` (+${unmatched.length - 15} more)` : ""}.`);
    } else if (obj.stat !== "PITP") {
      notes.push(`${obj.stat}: no Rotowire projections uploaded yet for this date -- Proj shows TBD.`);
    }
  }
  if (proEligibility === "verified") {
    const eligibleOnSlate = playerBase.filter((p) => p.proEligible).length;
    notes.push(`PRO ELIGIBILITY: verified against the Top Shot index (${(proDay.sets.length ? proDay.sets.join(", ") : proDay.badge)}${proDay.season ? `, ${proDay.season}` : ""}). ${eligibleOnSlate} of ${playerBase.length} players on this slate have a Moment in tonight's sets; the rest are excluded from the ranking.`);
    // Index players on tonight's teams that we couldn't match to the slate
    // (name spelling, a trade, or not on the active roster) -- admin review.
    const slateNames = new Set(playerBase.map((p) => normalizeName(p.name)));
    const teamsTonight = new Set(snapshot.games.flatMap((g) => [g.homeName, g.awayName]).filter(Boolean).map((t) => t.toLowerCase()));
    const misses = (proElig.index || []).filter((p) => p.team && teamsTonight.has(p.team.toLowerCase()) && !slateNames.has(normalizeName(p.name))).map((p) => p.name);
    if (misses.length) notes.push(`PRO ELIGIBILITY MISSES (in the index on tonight's teams, not matched on the slate): ${misses.slice(0, 25).join(", ")}${misses.length > 25 ? ` (+${misses.length - 25} more)` : ""}.`);
  } else if (proEligibility === "unverified") {
    notes.push(`PRO ELIGIBILITY: not verified (${proElig?.reason || "eligibility not fetched yet"}). No player is excluded on that basis.`);
  }
  if (snapshot.pbpPitp && Object.keys(snapshot.pbpPitp).length) {
    notes.push(`PITP L10/Proj: BALLDONTLIE has no box-score PITP for playoff games, so playoff PITP is counted from play-by-play (made layups, dunks, tips, putbacks, hooks and other twos within 8 feet; ${Object.keys(snapshot.pbpPitp).length} playoff games). Close to official PITP, not exact. YTD covers regular season and playoffs, like the other stats.`);
  } else if (snapshot.pbpError) {
    notes.push(`NOTE: playoff play-by-play unavailable (${snapshot.pbpError.slice(0, 80)}).`);
  }
  if (snapshot.playoffPitp && Object.keys(snapshot.playoffPitp).length) {
    notes.push(`PITP L10/Proj: BALLDONTLIE has no per-game playoff PITP, so L10 here is each player's playoff points in the paint per game from shot zones (restricted area + paint field goals x 2; ${Object.keys(snapshot.playoffPitp).length} players). YTD is regular season.`);
  } else if (snapshot.playoffPitpError) {
    notes.push(`NOTE: playoff shot zones unavailable (${snapshot.playoffPitpError.slice(0, 80)}); PITP L10/Proj show "--" for playoff games.`);
  } else if ((snapshot.postseasonGameIds || []).length && snapshot.needsAdvanced && !(snapshot.pbpPitp && Object.keys(snapshot.pbpPitp).length)) {
    notes.push(`PITP: BALLDONTLIE has no playoff points-in-the-paint data (per game or by shot zone), so PITP Proj uses each player's regular-season average (same as YTD) and PITP L10 shows "--".`);
  }
  if (snapshot.advancedError) {
    notes.push(`NOTE: advanced stats (PITP) could not be fetched for this league (${snapshot.advancedError.slice(0, 80)}); PITP shows "--".`);
  }
  if (building) {
    notes.push(`LOADING: ${loadedPlayers} of ${snapshot.totalPlayers} players loaded so far -- large slates finish over a couple of refreshes.`);
  }
  if (snapshot.truncatedRecent || snapshot.truncatedYtd) {
    notes.push("NOTE: game-window pagination hit its safety cap; some players' YTD/L10 windows may be based on an incomplete range.");
  }
  if (snapshot.truncatedYtdStats) {
    notes.push("NOTE: YTD for some players is based on the earliest games of the season only (stat pagination cap); L10 is always complete.");
  }

  return {
    ...baseReturn,
    objectives: weightedObjectives,
    note: notes.join(" "),
    players,
    teamAdvanced,
    _subrequests_used: snapshot.subrequestsUsed,
    _generated_at: new Date(snapshot.finishedAt || snapshot.startedAt).toISOString(),
  };
}

// -- Pro-night set eligibility -------------------------------------------------
// Pro nights are themed to Top Shot sets. The day carries proSets (list of set
// names), proSeason ("2026-27", optional) and proBadge (rookie_debut /
// rookie_year / any other keyword, optional). tome-topshot resolves which
// players have at least one Moment in those sets (/api/topshot/eligible, over
// the TOPSHOT service binding, authenticated with TOME_INTERNAL_TOKEN). The
// answer is cached per league/date here; a verified answer is reused for 6h,
// an unverified one is retried after 15 min. Anything short of a clean,
// complete, non-empty answer is "unverified" and excludes nobody.
const PRO_ELIG_PREFIX = "fastbreak:proelig:";
const PRO_ELIG_FRESH_MS = 6 * 60 * 60 * 1000;
const PRO_ELIG_RETRY_MS = 15 * 60 * 1000;
const PRO_ELIG_KEEP_VERIFIED_MS = 24 * 60 * 60 * 1000; // a failed refresh never downgrades a verified answer younger than this

function parseProSets(v) {
  const list = Array.isArray(v) ? v : String(v || "").split(/,|\s+or\s+|\s+and\s+/i);
  return [...new Set(list.map((s) => String(s || "").trim().replace(/^(or|and|&)\s+/i, "").trim()).filter(Boolean))];
}

// Admin entries mix Top Shot set names with badge names ("Rookie Debut,
// Season Tip-Off, or Fresh Threads"; "Top Shot Debut"; "Holo Icon, Metallic
// Gold, ..."). Normalize at read time so stored days work without re-entry:
// badge names become the badge, display names map to the index's set names,
// and reward badges (not in the index) make the night "unverified".
const PRO_BADGE_NAMES = { "rookie debut": "rookie_debut", "rookie year": "rookie_year", "top shot debut": "top_shot_debut" };
const PRO_SET_ALIASES = { "metallic gold": "Metallic Gold LE", "ts50": "Top Shot 50", "season tip off": "Season Tip-Off" };
const PRO_REWARD_RE = /challenge|leaderboard|crafting|reward/i;
const PRO_RESOLVABLE = new Set(["rookie_debut", "rookie_year", "top_shot_debut"]);

function normalizeProConfig(rawSets, rawBadge) {
  const sets = [];
  const badges = [];
  for (const item of parseProSets(rawSets)) {
    const key = item.toLowerCase().replace(/\s+/g, " ");
    if (PRO_BADGE_NAMES[key]) badges.push(PRO_BADGE_NAMES[key]);
    else if (PRO_REWARD_RE.test(item)) badges.push("reward");
    else sets.push(PRO_SET_ALIASES[key] || item);
  }
  for (const b of String(rawBadge || "").split(/[,;]/)) {
    const k = b.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!k) continue;
    if (PRO_RESOLVABLE.has(k)) badges.push(k);
    else if (PRO_BADGE_NAMES[k.replace(/_/g, " ")]) badges.push(PRO_BADGE_NAMES[k.replace(/_/g, " ")]);
    else badges.push(PRO_REWARD_RE.test(k) ? "reward" : k);
  }
  const uniq = [...new Set(badges)];
  // The index answers one badge per call. An unresolvable badge wins (the
  // night must read "unverified"); two resolvable badges can't be combined.
  let badge = uniq.find((b) => !PRO_RESOLVABLE.has(b)) || null;
  if (!badge && uniq.length > 1) badge = "multiple_badges";
  if (!badge) badge = uniq[0] || null;
  return { sets: [...new Set(sets)], badge };
}

function proConfigForDate(schedule, league, date) {
  const e = schedule?.[league]?.[date];
  if (!e) return null;
  let { sets, badge } = normalizeProConfig(e.proSets, e.proBadge);
  // Days saved with only the display string (sets and badge left blank).
  if (!sets.length && !badge && e.badgeSetName) ({ sets, badge } = normalizeProConfig(e.badgeSetName, null));
  if (!sets.length && !badge) return null;
  return { sets, season: String(e.proSeason || "").trim() || null, badge };
}

function proEligibilityQuery(league, pro) {
  const qs = new URLSearchParams();
  if (pro.sets.length) qs.set("sets", pro.sets.join(","));
  if (pro.badge) qs.set("badge", pro.badge);
  if (pro.season) qs.set("season", pro.season);
  qs.set("league", league);
  qs.set("nv", "3"); // name-normalizer version: bump to refetch every cached answer after a matching change
  return qs.toString();
}

async function fetchProEligibility(env, qs, pro) {
  if (!env.TOME_INTERNAL_TOKEN) return { status: "unverified", reason: "TOME_INTERNAL_TOKEN is not set on this Worker" };
  const init = { headers: { "X-Tome-Internal": env.TOME_INTERNAL_TOKEN } };
  try {
    let res = null;
    if (env.TOPSHOT) res = await env.TOPSHOT.fetch(`https://internal/api/topshot/eligible?${qs}`, init);
    else if (env.TOPSHOT_URL) res = await fetch(`${String(env.TOPSHOT_URL).replace(/\/$/, "")}/api/topshot/eligible?${qs}`, init);
    if (!res) return { status: "unverified", reason: "no TOPSHOT service binding" };
    if (!res.ok) return { status: "unverified", reason: `Top Shot index answered HTTP ${res.status}` };
    const b = await res.json();
    if (b.resolvable === false) return { status: "unverified", reason: b.reason || "badge is not resolvable from the Top Shot index" };
    if (b.complete === false) return { status: "unverified", reason: `Top Shot index is still resolving ${b.pending} Moment(s); retrying shortly` };
    const players = (b.players || []).filter((p) => p && p.name).map((p) => ({ name: p.name, team: p.team || null, sets: p.sets || [] }));
    if (!players.length) return { status: "unverified", reason: `no ${pro.season || ""} Moments found in ${pro.sets.join(", ") || pro.badge} yet`.replace(/\s+/g, " ") };
    // A listed set with zero Moments for the season means the index hasn't
    // swept that set yet (or it doesn't exist yet) -- don't half-filter.
    const emptySets = Object.entries(b.setCounts || {}).filter(([, n]) => n === 0).map(([name]) => name);
    if (emptySets.length) return { status: "unverified", reason: `no ${pro.season || ""} Moments indexed for ${emptySets.join(", ")} -- remove it from tonight's sets or re-sweep the index`.replace(/\s+/g, " ") };
    return {
      status: "verified",
      names: [...new Set(players.map((p) => normalizeName(p.name)))],
      index: players,
      count: players.length,
      indexedAt: b.indexedAt || null,
    };
  } catch (err) {
    return { status: "unverified", reason: `Top Shot index call failed: ${err.message}`.slice(0, 160) };
  }
}

// Returns null when the day has no Pro sets/badge configured, otherwise
// { status: "verified"|"unverified", names?, index?, reason?, ... }.
async function loadProEligibility(env, league, date, schedule, { allowFetch = true } = {}) {
  const pro = proConfigForDate(schedule, league, date);
  if (!pro) return null;
  const qs = proEligibilityQuery(league, pro);
  const key = `${PRO_ELIG_PREFIX}${league}:${date}`;
  const cached = await loadJSON(env, key);
  const sameQuery = cached && cached.query === qs;
  const age = sameQuery ? Date.now() - (cached.fetchedAt || 0) : Infinity;
  if (sameQuery && age < (cached.status === "verified" ? PRO_ELIG_FRESH_MS : PRO_ELIG_RETRY_MS)) return { ...cached, pro };
  if (!allowFetch) return sameQuery ? { ...cached, pro } : { status: "unverified", reason: "eligibility not fetched yet", pro };
  const rec = await fetchProEligibility(env, qs, pro);
  if (rec.status !== "verified" && sameQuery && cached.status === "verified" && age < PRO_ELIG_KEEP_VERIFIED_MS) {
    return { ...cached, pro };
  }
  const stored = { ...rec, query: qs, fetchedAt: Date.now() };
  await saveJSON(env, key, stored);
  return { ...stored, pro };
}

// Stamps proEligible on each player row when the answer is verified.
// Returns the day-level label ("verified" | "unverified").
function stampProEligibility(players, proElig) {
  if (!proElig) return null;
  if (proElig.status !== "verified") return "unverified";
  // Normalize at stamp time from the raw index names, so a normalizer change
  // applies to cached answers too.
  const ok = new Set(proElig.index ? proElig.index.map((p) => normalizeName(p.name)) : proElig.names || []);
  for (const p of players) p.proEligible = ok.has(normalizeName(p.name));
  return "verified";
}

// Serve-or-advance: returns the best available payload for (league, date,
// mode), spending up to `budget` BALLDONTLIE calls to start/continue the
// day's build when the published snapshot is missing or stale.
// serveOnly (public reads): never spend BALLDONTLIE calls on a viewer's
// request. Serve the published snapshot (fresh or not, flagged `refreshing`
// when stale), or the in-flight build's progress, or a "queued" stub. The
// cron (scheduled()) and admin-authenticated reads do the actual building.
async function buildDashboard(env, { league, date, mode, budget = MAX_SUBREQUESTS, serveOnly = false } = {}) {
  const cfg = leagueConfig(SUPPORTED_LEAGUES.includes(league) ? league : DEFAULT_LEAGUE);
  const targetDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayStr();
  const targetMode = SUPPORTED_MODES.includes(mode) ? mode : "Classic";
  const schedule = await withPulledProjections(env, await loadObjectivesSchedule(env), cfg.key, targetDate);
  // Pro nights: one call to tome-topshot at most every 6h (cached in KV).
  let proElig = null;
  if (targetMode === "Pro") {
    try {
      proElig = await loadProEligibility(env, cfg.key, targetDate, schedule);
    } catch (err) {
      proElig = { status: "unverified", reason: `eligibility lookup failed: ${err.message}`.slice(0, 160) };
    }
  }

  const published = await loadJSON(env, dayKey(cfg, targetDate));
  const publishedOk = published && published.needsAdvanced === dateNeedsAdvanced(schedule, cfg.key, targetDate);
  if (publishedOk && snapshotIsFresh(published, targetDate)) {
    const fresh = renderDayPayload(cfg, published, { mode: targetMode, schedule, proElig });
    // Serving a fresh snapshot costs no subrequests. renderDayPayload reports the
    // snapshot's ORIGINAL build cost (about 40 for a full NBA night), which the cron
    // tick added to its own spend, so on busy nights it believed it had no budget
    // left and never warmed upcoming run dates (they stayed "queued" with no games).
    fresh._subrequests_used = 0;
    return fresh;
  }

  if (serveOnly) {
    if (published && published.status === "done") {
      const payload = renderDayPayload(cfg, published, { mode: targetMode, schedule, proElig });
      payload.refreshing = true;
      payload.note += " Refreshing on the next scheduled update.";
      return payload;
    }
    const inflight = await loadJSON(env, dayBuildKey(cfg, targetDate));
    if (inflight && inflight.status === "building") {
      const payload = renderDayPayload(cfg, inflight, { mode: targetMode, schedule, proElig });
      payload.note += " Building on the scheduled updater; check back in a few minutes.";
      return payload;
    }
    return {
      dashboard_name: "Fast Break Dashboard",
      league: cfg.key,
      mode: targetMode,
      date: targetDate,
      dayNumber: dayNumberForDate(cfg.key, targetDate),
      runLabel: runForDate(cfg.key, targetDate).label,
      building: true,
      queued: true,
      progress: { loaded: 0, total: 0 },
      objectives: [],
      games: [],
      players: [],
      teamAdvanced: {},
      badgeSetName: null,
      note: `This ${cfg.key} date hasn't been built yet. It is queued for the next scheduled update (every 15-30 minutes in season); check back shortly.`,
    };
  }

  let state = await loadJSON(env, dayBuildKey(cfg, targetDate));
  const buildUsable = state && state.status === "building" && state.needsAdvanced === dateNeedsAdvanced(schedule, cfg.key, targetDate);
  let used = 0;
  if (!buildUsable) {
    state = await startDayBuild(cfg, env, { date: targetDate, schedule });
    used += state.subrequestsUsed;
    if (state.pendingChunks.length === 0 && !(state.pbpPending || []).length) {
      state.status = "done";
      state.finishedAt = Date.now();
    }
  }
  if (state.status === "building") {
    used += await advanceDayBuild(cfg, env, state, Math.max(0, budget - used));
  }

  if (state.status === "done") {
    await saveJSON(env, dayKey(cfg, targetDate), state);
    await env.FASTBREAK_KV.delete(dayBuildKey(cfg, targetDate));
    return renderDayPayload(cfg, state, { mode: targetMode, schedule, proElig });
  }

  await saveJSON(env, dayBuildKey(cfg, targetDate), state);
  // While a refresh is in flight, keep serving the last complete snapshot
  // (with a "refreshing" note) rather than a half-loaded slate -- even when
  // it predates a PITP objective change (PITP shows "--" until the rebuild
  // lands, which beats showing a third of the slate).
  if (published && published.status === "done") {
    const payload = renderDayPayload(cfg, published, { mode: targetMode, schedule, proElig });
    payload.refreshing = true;
    payload.note += " Refreshing in the background.";
    return payload;
  }
  return renderDayPayload(cfg, state, { mode: targetMode, schedule, proElig });
}

async function refreshAndStore(env, league) {
  const cfg = leagueConfig(league);
  const dashboard = await buildDashboard(env, { league, date: todayStr(), mode: "Classic" });
  if (!dashboard.building) await saveJSON(env, cfg.keys.latest, dashboard);
  return dashboard;
}

// Upcoming run dates the public may open (today+1 .. runEnd, capped) that
// don't have a fresh snapshot yet. The cron warms the first of these with
// its leftover budget each tick, so serveOnly reads find a snapshot.
async function staleUpcomingRunDates(env, league) {
  const cfg = leagueConfig(league);
  const today = todayStr();
  const schedule = await loadObjectivesSchedule(env);
  const out = [];
  for (let i = 1; i <= WARM_DAYS_AHEAD; i++) {
    const date = addDaysStr(today, i);
    if (!isWithinRun(cfg.key, date)) continue;
    const published = await loadJSON(env, dayKey(cfg, date));
    const ok = published && published.needsAdvanced === dateNeedsAdvanced(schedule, cfg.key, date);
    if (ok && snapshotIsFresh(published, date)) continue;
    out.push(date);
  }
  return out;
}

async function warmUpcomingRunDate(env, league, budget) {
  if (budget < 8) return null;
  const dates = await staleUpcomingRunDates(env, league);
  if (!dates.length) return null;
  const date = dates[0];
  const dashboard = await buildDashboard(env, { league, date, mode: "Classic", budget });
  return { date, building: Boolean(dashboard.building), used: dashboard._subrequests_used || 0 };
}

// -- Historic optimizer dataset (see the /historic/optimizer routes) -------------
const HISTORIC_OPTIMIZER_KEY = "fastbreak:historic:optimizer";
function validateHistoricOptimizer(b) {
  if (!b || typeof b !== "object") return "Body must be a JSON object.";
  if (!Array.isArray(b.players) || !b.players.length) return "players must be a non-empty array.";
  if (!Array.isArray(b.slates) || !b.slates.length) return "slates must be a non-empty array.";
  if (b.players.length > 2000) return "Too many players (max 2000).";
  const names = new Set();
  for (const p of b.players) {
    if (!p || typeof p.n !== "string" || !p.n) return "Every player needs a name (n).";
    if (typeof p.rp !== "number" || typeof p.avg !== "number") return `${p.n}: rp and avg must be numbers.`;
    if (!Array.isArray(p.g) || p.g.some((x) => typeof x !== "number")) return `${p.n}: g must be an array of numbers.`;
    if (p.s !== undefined && (!Array.isArray(p.s) || p.s.length !== p.g.length)) return `${p.n}: s must have one stat row per game in g.`;
    names.add(p.n);
  }
  for (const s of b.slates) {
    if (!s || !Array.isArray(s.players) || !Array.isArray(s.teams)) return "Every slate needs players and teams arrays.";
    const missing = s.players.find((n) => !names.has(n));
    if (missing) return `Slate "${s.label || ""}" lists "${missing}", who is not in players.`;
  }
  if (b.budget !== undefined && typeof b.budget !== "number") return "budget must be a number.";
  return null;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token, X-Tome-Key, X-Tome-Sub",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body, null, 2), { status, headers: corsHeaders });
}

// -- Constant-time secret comparison --------------------------------------------
// Plain `===` short-circuits on the first differing byte, which leaks how many
// leading characters of a guess match. Both branches below are constant-time:
// crypto.subtle.timingSafeEqual (Workers runtime) when available, otherwise a
// data-independent XOR fold over every byte. Length mismatches are handled by
// comparing the guess against itself so the work done is the same either way.
const __enc = new TextEncoder();
function secretEquals(presented, expected) {
  if (typeof presented !== "string" || typeof expected !== "string" || !expected) return false;
  const a = __enc.encode(presented);
  const b = __enc.encode(expected);
  const sameLength = a.length === b.length;
  const cmp = sameLength ? b : a; // always run a full comparison of a.length bytes
  let equal;
  if (globalThis.crypto?.subtle?.timingSafeEqual) {
    equal = crypto.subtle.timingSafeEqual(a, cmp);
  } else {
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ cmp[i];
    equal = diff === 0;
  }
  return sameLength && equal;
}

// True when `presented` equals ANY of `candidates`. Every candidate is
// compared (no early exit), so the timing doesn't reveal which one matched.
function secretInList(presented, candidates) {
  let found = false;
  for (const c of candidates) found = secretEquals(presented, c) || found;
  return found;
}

function checkAdminToken(request, env) {
  const token = request.headers.get("X-Admin-Token") || "";
  return secretEquals(token, env.FASTBREAK_ADMIN_TOKEN || "");
}

function unauthorized() {
  return json({ error: "Invalid or missing admin password." }, 401);
}

// -- Subscriber gate ------------------------------------------------------------
// Reads that return subscriber-tier data require X-Tome-Key (or ?key=) to
// match one of the comma-separated values in the TOME_SUBSCRIBER_KEYS secret.
// A comma-separated list lets a key rotate with an overlap window. The admin
// token also passes. With the secret unset the gate fails CLOSED (503 with a
// clear message) rather than silently serving everything.
function subscriberKeys(env) {
  return String(env.TOME_SUBSCRIBER_KEYS || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

function presentedKey(request, url) {
  return request.headers.get("X-Tome-Key") || url.searchParams.get("key") || "";
}


// -- Subscription-id gate (Beehiiv subscription via tome-proxy) ------------------
// The Dashboards post fills {{api_subscription_id}} into each subscriber's Open
// button, so the page can present X-Tome-Sub: sub_<uuid> (or ?sid=). This Worker
// asks tome-proxy over the AUTH service binding (wrangler.toml [[services]])
// whether that subscription is active on a tier that includes this product;
// tome-proxy owns the Beehiiv lookup, KV cache, and webhook invalidation. The
// call is authenticated by the shared TOME_INTERNAL_TOKEN secret. Absent
// binding or token = the sid path is simply not checked (shared key still works).
const AUTH_PRODUCT = "edge";
function presentedSubId(request, url) {
  return (request.headers.get("X-Tome-Sub") || url.searchParams.get("sid") || "").trim();
}
async function subscriptionCheck(request, url, env) {
  const sid = presentedSubId(request, url);
  if (!sid || !env.AUTH || !env.TOME_INTERNAL_TOKEN) return { checked: false, allowed: false, reason: null };
  try {
    const res = await env.AUTH.fetch(new Request(
      "https://tome-proxy/auth/subscription?sid=" + encodeURIComponent(sid) + "&need=" + AUTH_PRODUCT,
      { headers: { "X-Tome-Internal": env.TOME_INTERNAL_TOKEN } }
    ));
    if (res.status === 503) return { checked: true, allowed: false, reason: "retry" };
    if (!res.ok) return { checked: true, allowed: false, reason: "unknown" };
    const body = await res.json();
    return { checked: true, allowed: Boolean(body && body.allowed), reason: (body && body.reason) || null };
  } catch (e) {
    return { checked: true, allowed: false, reason: "retry" };
  }
}

async function subscriberGate(request, url, env) {
  if (checkAdminToken(request, env)) return null;
  const sub = await subscriptionCheck(request, url, env);
  if (sub.allowed) return null;
  const keys = subscriberKeys(env);
  if (!keys.length && !sub.checked) {
    return json({ error: "Subscriber access is not configured on this service (TOME_SUBSCRIBER_KEYS secret is unset)." }, 503);
  }
  if (keys.length && secretInList(presentedKey(request, url), keys)) return null;
  if (sub.checked && sub.reason === "retry") {
    return json({ error: "Could not verify your subscription right now. Try again in a minute.", retry: true }, 503);
  }
  return json({ error: "This data is for Tome Edge subscribers. Open the dashboard from the Dashboards page.", locked: true, reason: sub.checked ? sub.reason : undefined }, 401);
}

// -- Export gate (read-only table exports) -----------------------------------------
// The /api/fastbreak/export routes accept everything the subscriber gate does,
// plus an optional export-only key (TOME_EXPORT_KEYS secret, comma-separated).
// An export key unlocks these read-only tables and nothing else, so it can sit
// in a bookmarked URL for the article-drafting chat and be rotated on its own.
function exportKeys(env) {
  return String(env.TOME_EXPORT_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
}
async function exportGate(request, url, env) {
  const keys = exportKeys(env);
  if (keys.length && secretInList(presentedKey(request, url), keys)) return null;
  return subscriberGate(request, url, env);
}

const EXPORT_TABLES = ["classic", "pro", "historic-slate", "historic-players", "historic-lineup", "historic-results"];

// One day's Classic or Pro export. Serve-only: never spends BALLDONTLIE calls;
// the cron keeps the snapshot fresh (every 15 min for NBA in season).
async function exportDay(env, { league, date, mode }) {
  const d = await buildDashboard(env, { league, date, mode, serveOnly: true });
  // Was a target set for this date and mode, or is the payload showing DEFAULT_OBJECTIVES?
  const schedule = await loadObjectivesSchedule(env);
  const setList = schedule?.[d.league]?.[d.date]?.objectives?.[d.mode];
  const targetSet = Array.isArray(setList) && setList.length > 0;
  const status = d.queued ? "Not built yet; the scheduled updater builds it shortly." : d.building ? "Still building; some players may be missing." : d.refreshing ? "Last complete snapshot; a refresh is on its way." : null;
  return {
    league: d.league, date: d.date, mode: d.mode, dayNumber: d.dayNumber ?? null, runLabel: d.runLabel ?? null,
    objectives: ((d.objectives || []).length ? d.objectives : objectivesForDate(schedule, d.league, d.date, d.mode)).map((o) => ({
      stat: o.stat,
      label: o.label || o.stat,
      dailyTeamTarget: typeof o.dailyTeamTarget === "number" ? o.dailyTeamTarget : null,
      perPlayerTarget: typeof o.dailyTeamTarget === "number" ? round1(o.dailyTeamTarget / 5) : null,
    })),
    targetSet,
    badgeSetName: d.badgeSetName ?? null,
    proSets: Array.isArray(d.proSets) && d.proSets.length ? d.proSets.map((x) => (typeof x === "string" ? x : x?.name || x?.label || String(x))) : null,
    proEligibility: d.proEligibility ?? null,
    generatedAt: d._generated_at || null,
    building: Boolean(d.building), queued: Boolean(d.queued), refreshing: Boolean(d.refreshing),
    status,
    table: dayTable(d),
  };
}

// Lowest current listing per Historic player (any tier, with that listing's tier
// C/F, R, L or U, and the lowest per tier), from the tome-topshot
// index (service binding TOPSHOT, internal token). Cached 15 minutes in KV. Plain
// market data for the tables; nothing filters or picks players by price.
const HISTORIC_PRICES_KEY = "fastbreak:historic:lowasks";
const HISTORIC_PRICES_TTL_MS = 15 * 60 * 1000;
async function historicCfPrices(env, data) {
  try {
    const cached = await loadJSON(env, HISTORIC_PRICES_KEY);
    if (cached && cached.fetchedAt && Date.now() - Date.parse(cached.fetchedAt) < HISTORIC_PRICES_TTL_MS) return cached;
    if (!env.TOME_INTERNAL_TOKEN) return { error: "TOME_INTERNAL_TOKEN is not set on this Worker", players: {} };
    const names = [...new Set((data.players || []).map((p) => p.n))].join("|");
    const path = `/api/topshot/moment-lowask?names=${encodeURIComponent(names)}`;
    const init = { headers: { "X-Tome-Internal": env.TOME_INTERNAL_TOKEN } };
    let res = null;
    if (env.TOPSHOT) res = await env.TOPSHOT.fetch(`https://internal${path}`, init);
    else if (env.TOPSHOT_URL) res = await fetch(`${String(env.TOPSHOT_URL).replace(/\/$/, "")}${path}`, init);
    if (!res) return { error: "no TOPSHOT service binding", players: {} };
    if (!res.ok) return { error: `Top Shot index answered HTTP ${res.status}`, players: {} };
    const b = await res.json();
    const out = { asOf: b.asOf || null, fetchedAt: new Date().toISOString(), players: b.players || {} };
    await env.FASTBREAK_KV.put(HISTORIC_PRICES_KEY, JSON.stringify(out));
    return out;
  } catch (err) {
    return { error: String(err && err.message || err).slice(0, 200), players: {} };
  }
}

async function exportHistoric(env, { date, slateIndex, lineup }) {
  const data = await loadJSON(env, HISTORIC_OPTIMIZER_KEY);
  if (!data) return { error: "Historic optimizer data has not been uploaded yet." };
  const prices = await historicCfPrices(env, data);
  const h = historicExport(data, { todayET: todayStr(), date, slateIndex, prices });
  // Yesterday = the slate before this one; its results record, if the box
  // scores loaded automatically (see historic-auto.js).
  const prev = h.slateIndex > 0 ? data.slates[h.slateIndex - 1] : null;
  const record = prev && prev.date ? await loadJSON(env, HISTORIC_RESULTS_PREFIX + prev.date) : null;
  h.yesterday = historicResults(data, h.slateIndex, record, { lineup });
  return h;
}

function lineupParam(url) {
  const raw = url.searchParams.get("lineup");
  if (!raw) return undefined;
  return raw.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8);
}

function exportResponse(body, format, status = 200) {
  const types = { csv: "text/csv; charset=utf-8", md: "text/markdown; charset=utf-8", json: "application/json" };
  const headers = { ...corsHeaders, "Content-Type": types[format] || types.json, "Cache-Control": "no-store" };
  return new Response(typeof body === "string" ? body : JSON.stringify(body, null, 2), { status, headers });
}

// Optional Workers Rate Limiting binding (see wrangler.toml [[ratelimits]]).
// Keyed by client IP; silently skipped when the binding isn't configured.
async function rateLimited(request, env) {
  if (!env.PUBLIC_RATE_LIMITER) return null;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  try {
    const { success } = await env.PUBLIC_RATE_LIMITER.limit({ key: ip });
    if (!success) return json({ error: "Too many requests -- slow down." }, 429);
  } catch (err) {
    console.error("rate limiter error (allowing request):", err.message);
  }
  return null;
}

function leagueParam(url) {
  const raw = (url.searchParams.get("league") || DEFAULT_LEAGUE).toUpperCase();
  return SUPPORTED_LEAGUES.includes(raw) ? raw : DEFAULT_LEAGUE;
}

// Public on/off switch per league (FB-3). NBA stays greyed out on the page
// until the BALLDONTLIE key is entitled for NBA (GOAT tier for PITP) and an
// admin flips it on; WNBA defaults to on. Stored in KV so it survives deploys.
const LEAGUE_ENABLED_DEFAULT = { WNBA: true, NBA: false };
const LEAGUE_ENABLED_KEY = "fastbreak:league:enabled";
const KEY_CHECK_KEY = "fastbreak:keycheck";

async function loadLeagueEnabled(env) {
  const stored = (await loadJSON(env, LEAGUE_ENABLED_KEY)) || {};
  return { ...LEAGUE_ENABLED_DEFAULT, ...stored };
}

// Probes whether the key can read this league's ALL-STAR/GOAT endpoints
// (active players + advanced stats), which is what a live slate needs. One
// or two cheap calls; result cached in KV for the admin panel.
async function probeLeagueKey(env, league) {
  const cfg = leagueConfig(league);
  const result = { league, checkedAt: new Date().toISOString(), activePlayers: null, advancedStats: null };
  try {
    await leagueFetch(cfg, "/players/active?per_page=1", env);
    result.activePlayers = "ok";
  } catch (err) {
    result.activePlayers = err.message.slice(0, 160);
  }
  try {
    await bdlFetch(`${cfg.advancedUrl}?per_page=1`, env);
    result.advancedStats = "ok";
  } catch (err) {
    result.advancedStats = err.message.slice(0, 160);
  }
  result.entitled = result.activePlayers === "ok" && result.advancedStats === "ok";
  const all = (await loadJSON(env, KEY_CHECK_KEY)) || {};
  all[league] = result;
  await saveJSON(env, KEY_CHECK_KEY, all);
  return result;
}

function runInfo(league, enabledMap = LEAGUE_ENABLED_DEFAULT) {
  const cfg = leagueConfig(league);
  return {
    league,
    runLabel: cfg.run.label,
    runStart: cfg.run.start,
    runEnd: cfg.run.end,
    ...(cfg.run.runDates ? { runDates: cfg.run.runDates } : {}),
    ...(cfg.run.projected ? { runProjected: true } : {}),
    ...(Array.isArray(cfg.runs) ? { runs: cfg.runs.map((r) => ({ label: r.label, start: r.start, end: r.end, runDates: r.runDates, projected: !!r.projected })) } : {}),
    runLength: dayNumberForDate(league, cfg.run.end),
    seasonActive: cfg.seasonActive,
    enabled: enabledMap[league] !== false,
    todayET: todayStr(),
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const limited = await rateLimited(request, env);
    if (limited) return limited;

    // Live view for a given league/date/mode (defaults to WNBA/today/Classic).
    // Subscriber-gated. Public reads are serve-only (never spend BALLDONTLIE
    // calls); an admin-authenticated read may build on demand.
    if (url.pathname === "/" || url.pathname === "/dashboard" || url.pathname === "/api/fastbreak") {
      const gate = await subscriberGate(request, url, env);
      if (gate) return gate;
      try {
        const league = leagueParam(url);
        const date = url.searchParams.get("date") || todayStr();
        const mode = url.searchParams.get("mode") || "Classic";
        const serveOnly = !checkAdminToken(request, env);
        const dashboard = await buildDashboard(env, { league, date, mode, serveOnly });
        if (!serveOnly && date === todayStr() && mode === "Classic" && !dashboard.building) {
          await saveJSON(env, leagueConfig(league).keys.latest, dashboard);
        }
        return json(dashboard);
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    // Read-only table exports: the same tables as the page's Download CSV
    // buttons, built here from the Worker's own data (Historic at no
    // collector discount). Gated by exportGate (subscriber key, sub id, admin
    // token or an export-only key). Never spends BALLDONTLIE calls.
    //   GET /api/fastbreak/export/today[.md|.json]?league=NBA&date=YYYY-MM-DD
    //       every table in one response (Markdown by default)
    //   GET /api/fastbreak/export/<table>.csv|.json  (table: classic, pro,
    //       historic-slate, historic-players, historic-lineup)
    //       Historic tables also take ?slate=<index> or ?date=YYYY-MM-DD.
    if (url.pathname.startsWith("/api/fastbreak/export/") && request.method === "GET") {
      const gate = await exportGate(request, url, env);
      if (gate) return gate;
      const m = url.pathname.slice("/api/fastbreak/export/".length).match(/^([a-z-]+)(?:\.(csv|json|md))?$/);
      if (!m) return json({ error: "Unknown export.", tables: ["today", ...EXPORT_TABLES] }, 404);
      const [, name, ext] = m;
      const league = url.searchParams.get("league") ? leagueParam(url) : "NBA";
      const dateParam = url.searchParams.get("date");
      if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) return json({ error: "date must be YYYY-MM-DD." }, 400);
      const date = dateParam || todayStr();
      const slateParam = url.searchParams.get("slate");
      const slateIndex = slateParam == null ? undefined : Number(slateParam);
      try {
        if (name === "today") {
          const format = ext || "md";
          if (format === "csv") return json({ error: "today is Markdown or JSON; use a single table for CSV." }, 400);
          const [classic, pro] = await Promise.all([exportDay(env, { league, date, mode: "Classic" }), exportDay(env, { league, date, mode: "Pro" })]);
          let historic = null;
          if (league === "NBA") {
            try { historic = await exportHistoric(env, { date: dateParam || undefined, slateIndex, lineup: lineupParam(url) }); } catch (err) { historic = { error: err.message }; }
          }
          const bundle = { generatedAt: new Date().toISOString(), league, date, classic, pro, historic };
          return exportResponse(format === "json" ? bundle : exportMarkdown(bundle), format);
        }
        if (!EXPORT_TABLES.includes(name)) return json({ error: "Unknown export.", tables: ["today", ...EXPORT_TABLES] }, 404);
        const format = ext || "json";
        if (format === "md") return json({ error: "Single tables are CSV or JSON; use today.md for Markdown." }, 400);
        if (name === "classic" || name === "pro") {
          const d = await exportDay(env, { league, date, mode: name === "pro" ? "Pro" : "Classic" });
          return format === "csv" ? exportResponse(toCSV(d.table.headers, d.table.rows), "csv") : exportResponse(d, "json");
        }
        const h = await exportHistoric(env, { date: dateParam || undefined, slateIndex, lineup: lineupParam(url) });
        if (h.error) return json({ error: h.error }, 404);
        if (name === "historic-results") {
          const y = h.yesterday;
          if (!y) return json({ error: "No Historic slate before this one." }, 404);
          if (format === "json") return exportResponse(y, "json");
          return exportResponse(toCSV(y.table.headers, y.table.rows), "csv");
        }
        if (name === "historic-lineup") {
          if (format === "json") return exportResponse({ updated: h.updated, budget: h.budget, lineupSize: h.lineupSize, slate: h.slate, lineup: h.lineup, alternates: h.alternates, pricesAsOf: h.pricesAsOf, pricesNote: h.pricesNote }, "json");
          const rows = [];
          [h.lineup, ...h.alternates].forEach((l, i) => l && l.players.forEach((p) => rows.push([i === 0 ? "Top" : `Alternate ${i}`, p.name, p.team, p.rp, p.blend.toFixed(1), p.lowAsk == null ? "" : p.lowAsk.toFixed(2), p.lowAskTier || ""])));
          return exportResponse(toCSV(["Lineup", "Player", "Team", "RP", "Blend", HISTORIC_PRICE_HEADER, HISTORIC_TIER_HEADER], rows), "csv");
        }
        const t = name === "historic-slate" ? h.slateTable : h.playersTable;
        if (format === "csv") return exportResponse(toCSV(t.headers, t.rows), "csv");
        return exportResponse({ updated: h.updated, slate: h.slate, slates: h.slates, ...t }, "json");
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Freshness/health for the healthcheck Worker: pure KV reads, no
    // BALLDONTLIE calls, no subscriber data. Reports per league whether the
    // cron is ticking and how old the latest snapshot / Full Data are.
    if (url.pathname === "/api/fastbreak/health" && request.method === "GET") {
      const now = Date.now();
      const today = todayStr();
      const leagues = {};
      for (const league of SUPPORTED_LEAGUES) {
        const cfg = leagueConfig(league);
        const latest = await loadJSON(env, cfg.keys.latest);
        const fulldata = await loadJSON(env, cfg.keys.fulldata);
        const cron = await loadJSON(env, `${CRON_STATE_PREFIX}${league}`);
        const latestAt = latest?._generated_at ? Date.parse(latest._generated_at) : null;
        const fullAt = fulldata?.generated_at ? Date.parse(fulldata.generated_at) : null;
        leagues[league] = {
          seasonActive: isSeasonActive(league, today),
          cronIntervalMinutes: CRON_INTERVAL_MINUTES[league],
          lastCronTickAt: cron?.lastTickAt || null,
          lastCronTickAgeMs: cron?.lastTickAt ? now - Date.parse(cron.lastTickAt) : null,
          lastCronOkAt: cron?.lastOkAt || null,
          lastCronError: cron?.lastError || null,
          latestGeneratedAt: latest?._generated_at || null,
          latestAgeMs: latestAt ? now - latestAt : null,
          latestDate: latest?.date || null,
          latestPlayers: Array.isArray(latest?.players) ? latest.players.length : null,
          fulldataGeneratedAt: fulldata?.generated_at || null,
          fulldataAgeMs: fullAt ? now - fullAt : null,
          fulldataTeams: fulldata?.teams ? Object.keys(fulldata.teams).length : null,
        };
      }
      const historicAuto = await historicAutoStatus(env).catch((err) => ({ error: err.message }));
      historicAuto.backfill = await backfillStatus(env).catch((err) => ({ error: err.message }));
      return json({ ok: true, todayET: today, checkedAt: new Date(now).toISOString(), snapshotSchema: SNAPSHOT_SCHEMA, leagues, historicAuto });
    }

    // Run metadata for one league (or all) -- the frontend builds its day
    // toggle from this instead of hardcoding the windows.
    if (url.pathname === "/api/fastbreak/run" && request.method === "GET") {
      const enabledMap = await loadLeagueEnabled(env);
      if (url.searchParams.get("league") === "ALL") {
        return json(Object.fromEntries(SUPPORTED_LEAGUES.map((l) => [l, runInfo(l, enabledMap)])));
      }
      return json(runInfo(leagueParam(url), enabledMap));
    }

    // Admin: league on/off switch + key entitlement probe (FB-3).
    if (url.pathname === "/api/fastbreak/league/status" && request.method === "GET") {
      if (!checkAdminToken(request, env)) return unauthorized();
      return json({ enabled: await loadLeagueEnabled(env), keyCheck: (await loadJSON(env, KEY_CHECK_KEY)) || {} });
    }
    if (url.pathname === "/api/fastbreak/league/enable" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        const league = String(body.league || "").toUpperCase();
        if (!SUPPORTED_LEAGUES.includes(league)) throw new Error(`league must be one of ${SUPPORTED_LEAGUES.join(", ")}`);
        if (typeof body.enabled !== "boolean") throw new Error("enabled must be true or false");
        const current = await loadLeagueEnabled(env);
        current[league] = body.enabled;
        await saveJSON(env, LEAGUE_ENABLED_KEY, current);
        return json({ ok: true, enabled: current });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }
    if (url.pathname === "/api/fastbreak/league/keycheck" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json().catch(() => ({}));
        const league = String(body.league || "NBA").toUpperCase();
        if (!SUPPORTED_LEAGUES.includes(league)) throw new Error(`league must be one of ${SUPPORTED_LEAGUES.join(", ")}`);
        return json({ ok: true, ...(await probeLeagueKey(env, league)) });
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    // Admin password check for the frontend's unlock gate. The page never
    // holds the password itself -- it sends what the admin typed and we
    // compare against the FASTBREAK_ADMIN_TOKEN secret. Nothing is stored.
    // Admin diagnostic: asks BALLDONTLIE's advanced endpoint for one player's
    // PITP in that day's playoff games with each candidate filter, and reports
    // how many rows each returns. Read-only; ~6 BALLDONTLIE calls.
    // GET /api/fastbreak/admin/advanced-probe?league=WNBA&date=YYYY-MM-DD
    if (url.pathname === "/api/fastbreak/admin/advanced-probe" && request.method === "GET") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const cfg = leagueConfig(leagueParam(url));
        const date = url.searchParams.get("date") || todayStr();
        const snap = await loadJSON(env, dayKey(cfg, date));
        if (!snap) return json({ error: `no snapshot for ${cfg.key} ${date}` }, 404);
        const post = new Set(snap.postseasonGameIds || []);
        const l10 = snap.last10GameIds || [];
        const gameIds = l10.filter((id) => post.has(id)).slice(0, 5);
        const player = snap.roster.find((p) => Object.keys(snap.stats[p.id] || {}).some((g) => gameIds.includes(Number(g)))) || snap.roster[0];
        const base = `${cfg.advancedUrl}?player_ids[]=${player.id}&${gameIds.map((g) => `game_ids[]=${g}`).join("&")}&period=0&per_page=100`;
        const regIds = l10.filter((id) => !post.has(id)).slice(0, 5);
        const variants = {
          // Regular-season games from the same L10 window (the normal path).
          regular_games: regIds.length ? `${cfg.advancedUrl}?player_ids[]=${player.id}&${regIds.map((g) => `game_ids[]=${g}`).join("&")}&period=0&per_page=100` : null,
          none: base,
          seasons: `${base}&${seasonsQs(snap.seasons)}`,
          "season_type=playoffs": `${base}&season_type=playoffs`,
          "postseason=true": `${base}&postseason=true`,
          "season_type=3": `${base}&season_type=3`,
          "dates_only": `${cfg.advancedUrl}?player_ids[]=${player.id}&start_date=${addDaysStr(date, -30)}&end_date=${date}&period=0&per_page=100`,
        };
        if (cfg.shotLocationsUrl) {
          variants.shot_zones_playoffs = `${cfg.shotLocationsUrl}?player_ids[]=${player.id}&season=${cfg.seasonFor(date)}&season_type=playoffs&per_mode=per_game&per_page=100`;
        }
        const results = {};
        for (const [name, u] of Object.entries(variants)) {
          if (!u) { results[name] = { skipped: "no games of this kind in the window" }; continue; }
          try {
            const d = await bdlFetch(u, env);
            const rows = d.data || [];
            const first = rows[0];
            results[name] = {
              rows: rows.length,
              gameIds: rows.map((r) => r.game?.id ?? r.game_id).slice(0, 12),
              pitp: rows.map((r) => slimAdvRow(r).pitp).slice(0, 12),
              statsKeys: first ? Object.keys(first.stats || first).slice(0, 12) : [],
              zones: first?.stats?.shot_zones ? first.stats.shot_zones : undefined,
              // Every field (up to three levels down) whose name mentions
              // "paint", with its values across the rows -- finds the real
              // PITP field name if it isn't points_paint.
              paintFields: (() => {
                const out = {};
                const scan = (obj, prefix) => {
                  for (const [k, v] of Object.entries(obj || {})) {
                    if (v && typeof v === "object" && !Array.isArray(v)) { if (prefix.split(".").length < 4) scan(v, `${prefix}${k}.`); }
                    else if (/paint/i.test(k)) (out[prefix + k] = out[prefix + k] || []).push(v);
                  }
                };
                rows.forEach((r) => scan(r, ""));
                return out;
              })(),
            };
          } catch (err) {
            results[name] = { error: err.message.slice(0, 200) };
          }
        }
        // Play-by-play sample for one playoff game: shows whether shot text
        // carries enough (shot type / distance) to compute PITP per game.
        if (gameIds.length) {
          try {
            const d = await bdlFetch(`${cfg.base}/plays?game_id=${gameIds[0]}`, env);
            const plays = d.data || [];
            const made = plays.filter((pl) => pl.scoring_play && pl.score_value === 2);
            results.pbp = {
              gameId: gameIds[0],
              plays: plays.length,
              made2: made.length,
              nextCursor: d.meta?.next_cursor ?? null,
              sampleMade2: made.slice(0, 12).map((pl) => ({ type: pl.type, text: pl.text, team: pl.team?.abbreviation })),
              keys: plays[0] ? Object.keys(plays[0]) : [],
            };
          } catch (err) {
            results.pbp = { error: err.message.slice(0, 200) };
          }
        }
        return json({
          league: cfg.key, date, schema: snap.schema, player: player.name, playerId: player.id,
          last10GameIds: l10, postseasonGameIds: [...post].slice(0, 30), probedGameIds: gameIds,
          advancedError: snap.advancedError || null, results,
        });
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    if (url.pathname === "/api/fastbreak/admin/verify" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      return json({ ok: true });
    }

    // Objectives schedule (incl. uploaded Rotowire projections): subscriber-
    // gated view, editable only with the admin password.
    if (url.pathname === "/api/fastbreak/objectives" && request.method === "GET") {
      const gate = await subscriberGate(request, url, env);
      if (gate) return gate;
      const schedule = await loadObjectivesSchedule(env);
      return json({ leagues: SUPPORTED_LEAGUES, modes: SUPPORTED_MODES, schedule });
    }

    if (url.pathname === "/api/fastbreak/objectives/day" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        const schedule = await upsertObjectivesDay(env, {
          league: (body.league || DEFAULT_LEAGUE).toUpperCase(),
          date: body.date,
          mode: body.mode || "Classic",
          objectives: body.objectives,
          badgeSetName: body.badgeSetName,
          proSets: body.proSets,
          proSeason: body.proSeason,
          proBadge: body.proBadge,
        });
        return json({ ok: true, schedule });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Bulk-load Rotowire Proj values for one stat on one league/date. Shared
    // by Classic and Pro for that league.
    if (url.pathname === "/api/fastbreak/objectives/day/projections" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        const schedule = await upsertProjections(env, {
          league: (body.league || DEFAULT_LEAGUE).toUpperCase(),
          date: body.date,
          stat: body.stat,
          projections: body.projections,
        });
        return json({ ok: true, schedule });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Admin: force a day's snapshot to rebuild on the next load (e.g. after
    // changing a day's objectives from non-PITP to PITP, or a roster move).
    if (url.pathname === "/api/fastbreak/day/invalidate" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        const cfg = leagueConfig((body.league || DEFAULT_LEAGUE).toUpperCase());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || "")) throw new Error("date must be YYYY-MM-DD");
        await env.FASTBREAK_KV.delete(dayKey(cfg, body.date));
        await env.FASTBREAK_KV.delete(dayBuildKey(cfg, body.date));
        return json({ ok: true, league: cfg.key, date: body.date });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Full Data tab: cached leaguewide L10/YTD snapshot (plain KV read).
    if (url.pathname === "/api/fastbreak/fulldata" && request.method === "GET") {
      const gate = await subscriberGate(request, url, env);
      if (gate) return gate;
      const cfg = leagueConfig(leagueParam(url));
      const cached = await env.FASTBREAK_KV.get(cfg.keys.fulldata);
      if (!cached) {
        return json({ error: `${cfg.key} Full Data hasn't finished its first build yet -- check back shortly.` }, 503);
      }
      // Pro Eligible column: stamped from the requested (or today's) Pro day.
      // Everyone stays in Full Data; this only adds the flag.
      try {
        const proDate = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("date") || "") ? url.searchParams.get("date") : todayStr();
        const schedule = await loadObjectivesSchedule(env);
        const proElig = await loadProEligibility(env, cfg.key, proDate, schedule);
        if (proElig) {
          const payload = JSON.parse(cached);
          payload.proDate = proDate;
          payload.proSets = proElig.pro?.sets || null;
          payload.proSeason = proElig.pro?.season || null;
          payload.proBadge = proElig.pro?.badge || null;
          payload.proEligibility = stampProEligibility(payload.players || [], proElig);
          payload.proEligibilityReason = payload.proEligibility === "verified" ? null : proElig.reason || null;
          return json(payload);
        }
      } catch (err) {
        console.error("fulldata pro-eligibility stamp failed (serving unstamped):", err.message);
      }
      return new Response(cached, { headers: corsHeaders });
    }

    if (url.pathname === "/api/fastbreak/fulldata/build" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const league = leagueParam(url);
        const result = await advanceFullDataBuild(env, league, MAX_SUBREQUESTS - 4);
        return json({ ok: true, league, ...result });
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    if (url.pathname === "/api/fastbreak/fulldata/status" && request.method === "GET") {
      const cfg = leagueConfig(leagueParam(url));
      const state = await loadJSON(env, cfg.keys.fulldataBuild);
      const cached = await loadJSON(env, cfg.keys.fulldata);
      return json({
        league: cfg.key,
        buildStatus: state?.status || "not started",
        pendingChunks: state?.pendingChunks?.length ?? null,
        totalPlayersCached: cached?.players?.length ?? 0,
        lastGeneratedAt: cached?.generated_at ?? null,
      });
    }

    // -- NBA Historic (simulated season) -----------------------------------
    // Separate code path: reads/writes only "fastbreak:historic:*" keys and
    // never touches BALLDONTLIE. Advancing a day is an explicit admin action.

    if (url.pathname === "/api/fastbreak/historic" && request.method === "GET") {
      const gate = await subscriberGate(request, url, env);
      if (gate) return gate;
      try {
        const dayParam = url.searchParams.get("day");
        const day = dayParam ? Number(dayParam) : undefined;
        return json(await buildHistoricDashboard(env, { day }));
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    if (url.pathname === "/api/fastbreak/historic/status" && request.method === "GET") {
      try {
        return json(await getHistoricStatus(env));
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    if (url.pathname === "/api/fastbreak/historic/seed" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        return json(await seedHistoric(env, { players: body.players, schedule: body.schedule, objectives: body.objectives }));
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Admin: load/replace the Historic RP (Roster Points) price list -- the
    // DFS/salary-cap layer that runs alongside Day#/objectives, not instead
    // of it. Body is either { rpText: "<raw roster-builder paste>" } or an
    // already-parsed { rp: [{name, baseRP}, ...] }. Same pattern as the
    // sibling Historic admin routes: admin-token gated, additive on its own
    // KV key only.
    if (url.pathname === "/api/fastbreak/historic/rp" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        return json(await seedHistoricRP(env, { rpText: body.rpText, rp: body.rp }));
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Admin: set one Historic day's objectives (same 1-2 objective shape as
    // the live leagues, keyed by day number instead of calendar date).
    if (url.pathname === "/api/fastbreak/historic/objectives/day" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        return json(await upsertHistoricObjectivesDay(env, { day: body.day, date: body.date, objectives: body.objectives }));
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // -- Historic optimizer dataset (Top Shot Historic Legends) ---------------
    // The data behind the Historic tab (lineup optimizer) and the Historic
    // section of Full Data: players (base RP, site AVG, per-game FBP + stat
    // lines) and per-day slates. Subscriber-gated read; admin-token write.
    // Own KV key only -- never touches the simulated-season data above.
    if (url.pathname === "/api/fastbreak/historic/optimizer" && request.method === "GET") {
      const gate = await subscriberGate(request, url, env);
      if (gate) return gate;
      try {
        const data = await loadJSON(env, HISTORIC_OPTIMIZER_KEY);
        if (!data) return json({ error: "Historic optimizer data has not been uploaded yet." }, 404);
        return json(data);
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    if (url.pathname === "/api/fastbreak/historic/prices" && request.method === "GET") {
      const gate = await subscriberGate(request, url, env);
      if (gate) return gate;
      const data = await loadJSON(env, HISTORIC_OPTIMIZER_KEY);
      if (!data) return json({ error: "Historic optimizer data has not been uploaded yet." }, 404);
      const pr = await historicCfPrices(env, data);
      // byName: keyed by the exact names the optimizer data uses, so the page needs no matching.
      const byName = {};
      for (const p of data.players || []) {
        const x = pr.players ? pr.players[normalizeName(p.n)] : null;
        if (x && typeof x.lowAsk === "number") byName[p.n] = { ask: x.lowAsk, tier: x.tier || null, byTier: x.byTier || null };
      }
      return json({ asOf: pr.asOf || null, error: pr.error || null, byName });
    }

    if (url.pathname === "/api/fastbreak/historic/optimizer" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json();
        const problem = validateHistoricOptimizer(body);
        if (problem) return json({ error: problem }, 400);
        // A daily upload usually carries only the next day or two. Keep the dated
        // slates already stored for other days (later days built for the whole
        // run) instead of wiping them; ?replace=1 uploads exactly what was sent.
        let kept = 0;
        if (url.searchParams.get("replace") !== "1") {
          const existing = await loadJSON(env, HISTORIC_OPTIMIZER_KEY);
          const have = new Set(body.slates.map((x) => x && x.date).filter(Boolean));
          const extra = ((existing && existing.slates) || []).filter((x) => x && x.date && !have.has(x.date));
          if (extra.length) {
            kept = extra.length;
            body.slates = [...body.slates, ...extra].sort((x, y) => String(x.date || "").localeCompare(String(y.date || "")));
          }
        }
        await saveJSON(env, HISTORIC_OPTIMIZER_KEY, body);
        return json({ ok: true, players: body.players.length, slates: body.slates.length, keptExistingSlates: kept, updated: body.updated || null });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // Admin: load one Historic contest's box scores now (same path the cron
    // takes). Body: { contestId, dryRun } -- dryRun defaults to true and
    // returns the preview without saving. A contest is never applied twice.
    if (url.pathname === "/api/fastbreak/historic/auto/run" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json().catch(() => ({}));
        const contests = await fetchSchedule(env);
        const contest = contests.find((c) => c.id === body.contestId) || null;
        if (!contest) return json({ error: "contestId not found on the Historic page", contests: contests.map((c) => c.id) }, 400);
        return json(await ingestContest(env, contest, { validate: validateHistoricOptimizer, dryRun: body.dryRun !== false }));
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    // Admin: add the newest run's days on Top Shot's page as Historic tabs now
    // (the cron also does this once per ET day). Body: { dryRun } -- defaults to
    // false. Existing slates are never changed; past days are skipped.
    if (url.pathname === "/api/fastbreak/historic/slates/sync" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json().catch(() => ({}));
        const contests = await fetchSchedule(env);
        const todayET = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
        return json(await syncRunSlates(env, contests, { validate: validateHistoricOptimizer, todayET, dryRun: body.dryRun === true }));
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    if (url.pathname === "/api/fastbreak/historic/advance" && request.method === "POST") {
      if (!checkAdminToken(request, env)) return unauthorized();
      try {
        const body = await request.json().catch(() => ({}));
        const nextDay = body.day || (await getCurrentHistoricDay(env)) + (body.fromCurrent === false ? 0 : 1);
        const simResult = await simulateHistoricDay(env, nextDay);
        await setCurrentHistoricDay(env, nextDay);
        return json({ ok: true, day: nextDay, ...simResult });
      } catch (err) {
        return json({ error: err.message }, 500);
      }
    }

    return new Response("Not found", { status: 404, headers: corsHeaders });
  },

  // Two cron expressions in wrangler.toml, one per league (offset so they
  // never share an invocation's subrequest budget). Each tick refreshes
  // today's day snapshot for its league (only while that league is in
  // season) and spends the leftover budget on that league's Full Data build.
  async scheduled(event, env) {
    // Historic box scores have their own schedule and invocation (so they never
    // eat a league tick's subrequest budget). See worker/historic-auto.js.
    if (event.cron === HISTORIC_AUTO_CRON) {
      try {
        const r = await runHistoricAutoTick(env, { validate: validateHistoricOptimizer, nextRunDay: (d) => nextRunDay("NBA", d) });
        if (r.action !== "waiting") console.log("historic-auto:", JSON.stringify(r));
        // Leftover ticks (nothing to load tonight) redo older games with exact Leverage Map points.
        if (r.action === "idle" || r.action === "waiting") {
          const b = await runBackfillStep(env, { validate: validateHistoricOptimizer });
          if (b.action === "backfilled") console.log("historic-backfill:", JSON.stringify(b));
        }
      } catch (err) {
        console.error("historic-auto tick failed:", err.message);
      }
      return;
    }
    const league = event.cron === LEAGUE_CRONS.NBA ? "NBA" : "WNBA";
    const today = todayStr();
    // Heartbeat for /api/fastbreak/health -- written on every tick, in or out
    // of season, so "the cron stopped firing" is distinguishable from "off
    // season" by the healthcheck Worker.
    const cronKey = `${CRON_STATE_PREFIX}${league}`;
    const cronState = (await loadJSON(env, cronKey)) || {};
    cronState.lastTickAt = new Date().toISOString();
    cronState.cron = event.cron;
    if (!isSeasonActive(league, today)) {
      cronState.lastSkippedOffSeasonAt = cronState.lastTickAt;
      await saveJSON(env, cronKey, cronState);
      console.log(`${league} not in season on ${today}; skipping cron refresh.`);
      return;
    }

    let dashboard = null;
    try {
      dashboard = await refreshAndStore(env, league);
      cronState.lastOkAt = new Date().toISOString();
      cronState.lastError = null;
    } catch (err) {
      cronState.lastError = `${new Date().toISOString()} ${err.message}`.slice(0, 300);
      console.error(`fastbreak-refresh ${league} scheduled run failed:`, err.message);
    }
    await saveJSON(env, cronKey, cronState);

    let used = dashboard?._subrequests_used || 0;

    // Keep today's Pro-night eligibility warm (one tome-topshot call at most
    // every 6h; a no-op on days without Pro sets).
    try {
      const proElig = await loadProEligibility(env, league, today, await loadObjectivesSchedule(env));
      if (proElig) used += 1;
    } catch (err) {
      console.error(`${league} pro-eligibility refresh failed (continuing):`, err.message);
    }

    // Pre-build the next stale run date so public (serve-only) reads never
    // wait on a build. Only when today's slate isn't itself mid-build.
    if (!dashboard?.building) {
      try {
        const warmed = await warmUpcomingRunDate(env, league, MAX_SUBREQUESTS - used - 4);
        if (warmed) used += warmed.used;
      } catch (err) {
        console.error(`${league} run-date warm tick failed (continuing):`, err.message);
      }
    }

    // Historic days for a run Top Shot posted during the day. The overnight
    // Historic cron (00-09 UTC) does this itself, so skip those hours.
    if (league === "NBA" && new Date().getUTCHours() >= 10) {
      try {
        const h = await ensureRunDaySlate(env, { validate: validateHistoricOptimizer, todayET: today, runDay: nextRunDay("NBA", today) });
        if (h.action === "synced") {
          used += 4; // page fetch plus the dataset reads and write
          console.log("historic-slates:", JSON.stringify({ run: h.run, added: h.added, updated: h.updated, missingRunDay: h.missingRunDay }));
        }
      } catch (err) {
        console.error("historic slate check failed (continuing):", err.message);
      }
    }

    const fullDataBudget = MAX_SUBREQUESTS - used - 4;
    if (fullDataBudget > 0) {
      try {
        await advanceFullDataBuild(env, league, fullDataBudget);
      } catch (err) {
        console.error(`${league} full-data build tick failed (continuing):`, err.message);
      }
    }
    // NBA Historic is NOT advanced here -- see /api/fastbreak/historic/advance.
  },
};

const CRON_STATE_PREFIX = "fastbreak:cron:";
// Minutes between ticks per league (derived from LEAGUE_CRONS; reported by
// /api/fastbreak/health so the healthcheck can size its staleness window).
const CRON_INTERVAL_MINUTES = { WNBA: 30, NBA: 15 };

// Keep in sync with [triggers] crons in wrangler.toml.
const LEAGUE_CRONS = {
  WNBA: "*/30 * * * *",
  NBA: "7-59/15 * * * *",
};

// Exported for local/unit testing only (not used by the Worker runtime).
export const __testables__ = {
  loadPulledProjections,
  mergePulledProjections,
  normalizeProConfig,
  proConfigForDate,
  proEligibilityQuery,
  LEAGUES,
  SUPPORTED_LEAGUES,
  SUPPORTED_MODES,
  STAT_FIELD_MAP,
  average,
  round1,
  rankDescending,
  colorTier,
  computeAutoWeights,
  validateObjectives,
  objectivesForDate,
  formatGameTime,
  pickLastNGameIdsPerTeam,
  buildDashboard,
  renderDayPayload,
  normalizePlayerName,
  upsertProjections,
  upsertObjectivesDay,
  projectionsForDate,
  dayNumberForDate,
  isWithinRun,
  runForDate,
  currentRunOf,
  nextRunDay,
  isSeasonActive,
  getGamesForDate,
  isExhibitionGame,
  secretEquals,
  secretInList,
  etDateStrForGame,
  etDateStr,
  etHour,
  todayStr,
  addDaysStr,
  slimGame,
  computeTeamScoring,
  computeTeamAdvancedMetrics,
  advanceFullDataBuild,
  FULLDATA_STAT_CODES,
  TEAM_BOX_CODES,
  OBJECTIVES_KV_KEY,
  dayKey,
  dayBuildKey,
  LEAGUE_CRONS,
  MAX_SUBREQUESTS,
  validateHistoricOptimizer,
  exportGate,
};
