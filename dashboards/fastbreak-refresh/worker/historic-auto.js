// Automatic nightly box-score load for the Historic optimizer dataset.
//
// What it does, once per Historic contest day:
//   1. Reads the Historic contest schedule from Top Shot's PUBLIC Fast Break
//      page (plain fetch, no sign-in, no API token). The page embeds every
//      contest of the run with its games, start times and statuses.
//   2. Waits until 15 minutes after the day's last game starts (the contest's
//      locksAt, which Top Shot sets to the last tip) and every game is Final.
//   3. Opens the same public page in Cloudflare Browser Run (the BROWSER
//      binding, Quick Actions "content"), clicks each game's "Box score"
//      button and reads the tables (MIN PTS FG 3PT FT REB AST STL BLK).
//   4. Appends one stat row (s) and one rescored game (g) to every matched
//      player in fastbreak:historic:optimizer, validates and saves.
//
// Never touches prices (rp/avg) or slates: the next day's roster and prices
// still come from the roster-builder paste (build_historic_day.py).
// Each contest is applied once: the dataset carries boxScoreContests, and
// fastbreak:historic:auto keeps the run log. Contests that had already ended
// when the automation first ran are marked as skipped, never backfilled.

import { normalizeName } from "../../shared/names.js";
import { prepareHistoric, optimizeSlate, rpOf } from "./exports.js";

export const HISTORIC_AUTO_CRON = "3-58/5 0-9 * * *"; // every 5 min, 00:03-09:58 UTC (evening ET)
export const HISTORIC_AUTO_STATE_KEY = "fastbreak:historic:auto";
export const HISTORIC_PAGE = "https://nbatopshot.com/fastbreak?league=simulation";
export const DELAY_AFTER_LAST_TIP_MS = 15 * 60 * 1000;
// One record per Historic day (ET date of the contest lock), written when its box
// scores load: every player's line and Fast Break score that night, plus the
// lineup the data had on top before the games (no collector discount).
export const HISTORIC_RESULTS_PREFIX = "fastbreak:historic:results:";
const MAX_BROWSER_ATTEMPTS = 4; // per contest; keeps a bad night well inside Browser Run's free 10 min/day
const MAX_AGE_AFTER_LOCK_MS = 36 * 3600 * 1000; // never chase a contest older than this
const RESULT_ID = "tome-historic-bs";

// Same weights as dashboards/lines/build_historic_day.py (2026-27 scoring).
// Turnovers are not in Top Shot's box score, so rescore() estimates them as 1.5.
// Since Dec 20, 2026 applyBoxScores uses the exact points from the Stats tab's
// Leverage map instead, and falls back to rescore() only for a player it lacks.
const W = { PTS: 1, REB: 1, AST: 2, STL: 3, BLK: 3, "3PM": 0.5, DD: 5, TD: 10 };
const TOV_EST = 1.5;
const DEFAULT_CODES = ["PTS", "REB", "AST", "STL", "BLK", "3PM"];

export function rescore(codes, line) {
  const v = {};
  codes.forEach((c, i) => (v[c] = line[i] || 0));
  const cats = ["PTS", "REB", "AST", "STL", "BLK"].filter((k) => (v[k] || 0) >= 10).length;
  let pts = 0;
  for (const k of ["PTS", "REB", "AST", "STL", "BLK", "3PM"]) pts += W[k] * (v[k] || 0);
  const total = pts + (cats >= 2 ? W.DD : 0) + (cats >= 3 ? W.TD : 0) - TOV_EST;
  return Math.round(total * 10) / 10;
}

// -- Schedule (public page HTML) ---------------------------------------------

const tsSeconds = (t) => {
  if (!t) return null;
  const n = Number(String(t.seconds ?? t).replace(/^\$n/, ""));
  return Number.isFinite(n) ? n : null;
};

// Returns the JSON text of the object/array starting at s[i].
function grabBalanced(s, i) {
  let depth = 0, inStr = false;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (inStr) {
      if (c === "\\") { j++; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (!depth) return s.slice(i, j + 1);
    }
  }
  return null;
}

// The page ships its data as a Next.js flight payload: JSON inside a JS string,
// so quotes arrive as \". Unescape until the contest objects read as JSON.
export function parseHistoricSchedule(html) {
  let h = String(html || "");
  for (let n = 0; n < 4 && !h.includes('{"$typeName":"atlas.v1.Contest"'); n++) {
    h = h.replace(/\\(["\\/])/g, "$1");
  }
  const marker = '{"$typeName":"atlas.v1.Contest","id":"';
  const contests = new Map();
  let at = h.indexOf(marker);
  while (at !== -1) {
    const txt = grabBalanced(h, at);
    if (txt) {
      try {
        const c = JSON.parse(txt);
        if (/^run-fb-historic-/.test(c.id) && Array.isArray(c.slateGames) && !contests.has(c.id)) {
          const games = c.slateGames.map((g) => ({
            gameId: g.gameId,
            home: String(g.homeTeamId || ""),
            away: String(g.awayTeamId || ""),
            status: g.status,
            startsAt: tsSeconds(g.scheduledAt),
          }));
          const starts = games.map((g) => g.startsAt).filter((x) => x != null);
          contests.set(c.id, {
            id: c.id,
            runId: c.runId,
            name: c.name || c.id,
            status: c.status,
            locksAt: tsSeconds(c.locksAt) ?? (starts.length ? Math.max(...starts) : null),
            endsAt: tsSeconds(c.endsAt),
            lastStart: starts.length ? Math.max(...starts) : null,
            games,
          });
        }
      } catch {
        /* not a complete contest object; keep scanning */
      }
    }
    at = h.indexOf(marker, at + marker.length);
  }
  return [...contests.values()].sort((a, b) => (a.locksAt || 0) - (b.locksAt || 0));
}

const GAME_FINAL = 3;
export const allFinal = (c) => c.games.length > 0 && c.games.every((g) => g.status === GAME_FINAL);
export const dueAtMs = (c) => ((c.lastStart ?? c.locksAt) || 0) * 1000 + DELAY_AFTER_LAST_TIP_MS;

// -- Box scores (Browser Run) --------------------------------------------------

// Runs inside the rendered page. Clicks each game's "Box score" button, reads
// the dialog's tables, closes it, and leaves the result as JSON in a script
// tag that the Quick Action waits for. Reads only; it never signs in.
export const BOX_SCORE_PAGE_SCRIPT = `(async () => {
  const out = { games: [], errors: [] };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const label = (el) => ((el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").trim().toLowerCase());
  const finish = () => {
    const el = document.createElement("script");
    el.type = "application/json";
    el.id = "${RESULT_ID}";
    el.textContent = JSON.stringify(out);
    document.body.appendChild(el);
  };
  // Exact Fast Break points per player, from the Stats tab's Leverage map.
  // Each dot is a button labelled "Dwight Howard, 42 points on 44% of lineups".
  // These include real turnovers, which the box score does not show.
  const readLeverage = async () => {
    const re = /^(.+), (-?\\d+(?:\\.\\d+)?) points? on /;
    let found = [];
    for (let i = 0; i < 40 && !found.length; i++) {
      found = [...document.querySelectorAll("button[aria-label]")]
        .map((b) => (b.getAttribute("aria-label") || "").match(re))
        .filter(Boolean)
        .map((m) => ({ name: m[1].trim(), pts: Number(m[2]) }));
      if (!found.length) await sleep(250);
    }
    return found;
  };
  try {
    try { out.fbp = await readLeverage(); } catch (e) { out.fbp = []; out.errors.push("leverage map: " + String(e && e.message || e)); }
    if (!out.fbp.length) out.errors.push("leverage map: no player points found");
    let buttons = [];
    for (let i = 0; i < 60 && !buttons.length; i++) {
      buttons = [...document.querySelectorAll("button")].filter((b) => label(b) === "box score" && !b.closest("[role=dialog]"));
      if (!buttons.length) await sleep(500);
    }
    if (!buttons.length) out.errors.push("no Box score buttons found");
    const sig = (d) => [...d.querySelectorAll("tbody tr button")].map((b) => b.getAttribute("aria-label")).join("|");
    const seen = new Set();
    for (let gi = 0; gi < buttons.length; gi++) {
      // Let the previous dialog finish closing before opening the next one.
      for (let i = 0; i < 40 && document.querySelector("[role=dialog] table"); i++) await sleep(150);
      buttons[gi].click();
      let dlg = null;
      for (let i = 0; i < 40; i++) {
        dlg = [...document.querySelectorAll("[role=dialog]")].find((d) => d.querySelectorAll("table tbody tr").length && !seen.has(sig(d)));
        if (dlg) break;
        await sleep(250);
      }
      if (dlg) seen.add(sig(dlg));
      if (!dlg) { out.errors.push("game " + gi + ": box score did not open"); continue; }
      const teams = [];
      for (const table of dlg.querySelectorAll("table")) {
        const head = [...table.querySelectorAll("thead th, thead [role=columnheader]")].map((th) => th.textContent.trim().toUpperCase());
        // The team header ("TOR Home") comes just before its table.
        let hm = null;
        for (let a = table.parentElement, k = 0; a && a !== dlg && k < 4 && !hm; a = a.parentElement, k++) {
          const t = a.textContent || "";
          const at = t.indexOf(table.textContent);
          hm = (at > 0 ? t.slice(0, at) : "").match(/([A-Z]{2,4})\\s*(Home|Away)\\s*$/);
        }
        const abbr = hm ? hm[1] : null, side = hm ? hm[2].toLowerCase() : null;
        const rows = [];
        for (const tr of table.querySelectorAll("tbody tr")) {
          const btn = tr.querySelector("button");
          const aria = (btn && btn.getAttribute("aria-label")) || "";
          const m = aria.match(/^Show (.+?)(?:'s|')\\s+detail$/);
          const cells = [...tr.querySelectorAll("td")].map((td) => td.textContent.trim());
          const row = { name: m ? m[1] : "", short: btn ? btn.textContent.trim() : "", cells };
          head.slice(1).forEach((h, i) => (row[h] = cells[i]));
          rows.push(row);
        }
        teams.push({ abbr, side, head, rows });
      }
      out.games.push({ index: gi, teams });
      const close = [...dlg.querySelectorAll("button")].find((b) => label(b) === "close");
      if (close) close.click();
      else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      for (let i = 0; i < 20 && document.querySelector("[role=dialog] table"); i++) await sleep(150);
    }
  } catch (e) {
    out.errors.push(String(e && e.message || e));
  }
  finish();
})();`;

export function contestPageUrl(contestId) {
  // tab=stats shows the Leverage map (exact points) as well as the box score buttons.
  return `${HISTORIC_PAGE}&tab=stats&contest=${encodeURIComponent(contestId)}`;
}

export async function fetchBoxScores(env, contestId) {
  if (!env.BROWSER || typeof env.BROWSER.quickAction !== "function") {
    throw new Error("BROWSER binding is not configured (add [browser] binding = \"BROWSER\" in wrangler.toml)");
  }
  const res = await env.BROWSER.quickAction("content", {
    url: contestPageUrl(contestId),
    gotoOptions: { waitUntil: "networkidle2", timeout: 45000 },
    addScriptTag: [{ content: BOX_SCORE_PAGE_SCRIPT }],
    waitForSelector: { selector: `#${RESULT_ID}`, timeout: 60000 },
    rejectResourceTypes: ["image", "media", "font"],
  });
  if (!res.ok) throw new Error(`Browser Run ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = await res.json();
  if (!body.success || typeof body.result !== "string") throw new Error("Browser Run returned no page content");
  return parseBoxScoreResult(body.result);
}

export function parseBoxScoreResult(html) {
  const m = String(html).match(new RegExp(`<script[^>]*id="${RESULT_ID}"[^>]*>([\\s\\S]*?)</script>`));
  if (!m) throw new Error("box score result block missing from the rendered page");
  return JSON.parse(m[1]);
}

// -- Applying one day to the dataset ---------------------------------------------

const made = (v) => {
  const m = String(v || "").match(/^(\d+)\s*-\s*(\d+)$/);
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
};
const num = (v) => {
  const n = Number(String(v ?? "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const minutes = (v) => {
  const m = String(v || "").match(/^(\d+):(\d+)$/);
  return m ? Number(m[1]) + Number(m[2]) / 60 : num(v);
};

// One stat value for a dataset statCode from a box-score row.
export function statFor(code, row) {
  switch (code) {
    case "PTS": case "REB": case "AST": case "STL": case "BLK": return num(row[code]);
    case "3PM": return made(row["3PT"])[0];
    case "3PA": return made(row["3PT"])[1];
    case "FGM": return made(row.FG)[0];
    case "FGA": return made(row.FG)[1];
    case "FTM": return made(row.FT)[0];
    case "FTA": return made(row.FT)[1];
    case "MIN": return Math.round(minutes(row.MIN) * 10) / 10;
    default: return 0;
  }
}

export function applyBoxScores(dataset, contest, box) {
  const D = dataset;
  const codes = Array.isArray(D.statCodes) && D.statCodes.length ? D.statCodes : DEFAULT_CODES;
  const byName = new Map();
  for (const p of D.players) {
    const k = normalizeName(p.n);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(p);
  }
  const unmatched = [];
  const appended = [];
  const lines = []; // every row read, for the day's results record
  // A player who isn't in the dataset yet (no roster-builder price) has nowhere to go, so
  // their line is held in pendingBoxScores. build_historic_day.py moves the held games onto the
  // player the first time they show up in a roster paste, so no game is lost.
  const pending = Array.isArray(D.pendingBoxScores) ? D.pendingBoxScores : [];
  const held = [];
  const seen = new Set();
  // Exact Fast Break points from the Leverage map, by player name. When a player has one,
  // it replaces our box-score rescore (which can only estimate turnovers as 1.5).
  const exact = new Map();
  for (const e of box.fbp || []) {
    const k = normalizeName(e.name);
    if (k && Number.isFinite(e.pts)) exact.set(k, e.pts);
  }
  const estimated = [];
  let exactUsed = 0;
  const fbpFor = (name, line) => {
    const k = normalizeName(name);
    if (exact.has(k)) { exactUsed++; return exact.get(k); }
    estimated.push(name);
    return rescore(codes, line);
  };
  let rows = 0;
  for (const game of box.games || []) {
    for (const team of game.teams || []) {
      for (const r of team.rows || []) {
        rows++;
        const key = normalizeName(r.name);
        let cands = byName.get(key) || [];
        if (!cands.length && key) {
          const line = codes.map((c) => statFor(c, r));
          let h = pending.find((x) => normalizeName(x.n) === key && (!x.t || !team.abbr || x.t === team.abbr));
          if (!h) { h = { n: r.name, t: team.abbr || "", g: [], s: [] }; pending.push(h); }
          h.s.push(line);
          h.g.push(fbpFor(r.name, line));
          lines.push({ n: r.name, t: team.abbr || "", fbp: h.g[h.g.length - 1], s: line, held: true });
          held.push(`${r.name} (${team.abbr || "?"})`);
          continue;
        }
        if (cands.length > 1 && team.abbr) cands = cands.filter((p) => p.t === team.abbr);
        const p = cands.length === 1 ? cands[0] : null;
        if (!p || seen.has(p)) {
          unmatched.push(`${r.name || r.short} (${team.abbr || "?"})`);
          continue;
        }
        seen.add(p);
        const line = codes.map((c) => statFor(c, r));
        if (!Array.isArray(p.s)) p.s = p.g.map(() => codes.map(() => 0)); // keep s aligned with g
        p.s.push(line);
        p.g.push(fbpFor(r.name || p.n, line));
        lines.push({ n: p.n, t: p.t || team.abbr || "", fbp: p.g[p.g.length - 1], s: line });
        appended.push(p.n);
      }
    }
  }
  if (pending.length) D.pendingBoxScores = pending;
  D.boxScoreContests = [...(D.boxScoreContests || []), contest.id].slice(-120);
  D.boxScoresUpdated = contest.name;
  D.boxScoresUpdatedAt = new Date().toISOString();
  return { rows, appended: appended.length, held, unmatched, lines, exactPoints: exactUsed, estimatedPoints: estimated };
}

// ET calendar date (YYYY-MM-DD) of a contest, from its lock (the last tip).
export function contestDateET(contest) {
  const sec = contest.locksAt ?? contest.lastStart;
  if (!sec) return null;
  return new Date(sec * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

// The day's results record. `before` is the dataset as it stood before the
// box scores were added, so dataTopLineup is what the data had on top going in.
export function buildResultsRecord(before, contest, result) {
  const date = contestDateET(contest);
  const slate = (before.slates || []).find((s) => s.date && s.date === date) || null;
  let dataTopLineup = null;
  if (slate) {
    try {
      const D = prepareHistoric(before);
      const byName = Object.fromEntries(D.players.map((p) => [p.n, p]));
      const pool = slate.players.map((n) => byName[n]).filter(Boolean);
      const best = optimizeSlate(D, pool).best;
      if (best.length) dataTopLineup = { players: best.map((p) => p.n), rpUsed: best.reduce((a, p) => a + rpOf(p), 0), projected: Math.round(best.reduce((a, p) => a + p.blend, 0) * 10) / 10 };
    } catch {
      dataTopLineup = null;
    }
  }
  return {
    contest: contest.id,
    name: contest.name || contest.id,
    date,
    slateLabel: slate ? slate.label || null : null,
    statCodes: Array.isArray(before.statCodes) && before.statCodes.length ? before.statCodes : DEFAULT_CODES,
    loadedAt: new Date().toISOString(),
    players: result.lines,
    dataTopLineup,
  };
}

// -- Cron tick ----------------------------------------------------------------------

async function loadJSON(env, key) {
  const raw = await env.FASTBREAK_KV.get(key);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
const saveJSON = (env, key, v) => env.FASTBREAK_KV.put(key, JSON.stringify(v));

export async function fetchSchedule(env, fetchImpl = fetch) {
  const res = await fetchImpl(HISTORIC_PAGE, { headers: { "User-Agent": "Mozilla/5.0 (compatible; TomeCollective-FastBreak/1.0)" } });
  if (!res.ok) throw new Error(`Top Shot page returned ${res.status}`);
  const contests = parseHistoricSchedule(await res.text());
  if (!contests.length) throw new Error("no Historic contests found on the public page");
  return contests;
}

// NBA team id -> abbreviation (the ids Top Shot's contests use). Same map as
// dashboards/lines/build_historic_run.py.
export const NBA_TEAM_IDS = {
  1610612737: "ATL", 1610612738: "BOS", 1610612739: "CLE", 1610612740: "NOP", 1610612741: "CHI",
  1610612742: "DAL", 1610612743: "DEN", 1610612744: "GSW", 1610612745: "HOU", 1610612746: "LAC",
  1610612747: "LAL", 1610612748: "MIA", 1610612749: "MIL", 1610612750: "MIN", 1610612751: "BKN",
  1610612752: "NYK", 1610612753: "ORL", 1610612754: "IND", 1610612755: "PHI", 1610612756: "PHX",
  1610612757: "POR", 1610612758: "SAC", 1610612759: "SAS", 1610612760: "OKC", 1610612761: "TOR",
  1610612762: "UTA", 1610612763: "MEM", 1610612764: "WAS", 1610612765: "DET", 1610612766: "CHA",
};
const SLATE_KEEP_DAYS = 30;
const slateLabel = (date) => {
  const d = new Date(`${date}T12:00:00Z`);
  return `${d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}, ${d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })} ${d.getUTCDate()}`;
};

// The day's matchups, in tip-off order: [{ away, home, startsAt }] (startsAt in
// unix seconds). The Historic tab shows them as the same game tiles as Classic.
function slateGames(contest) {
  return contest.games
    .map((g) => ({ away: NBA_TEAM_IDS[g.away] || "", home: NBA_TEAM_IDS[g.home] || "", startsAt: g.startsAt ?? null }))
    .filter((g) => g.away && g.home)
    .sort((a, b) => (a.startsAt || 0) - (b.startsAt || 0));
}

// True when a run day still has to be read from Top Shot's page: no slate, or an
// auto slate without its matchups (added before slates carried games).
export function needsSlate(D, date) {
  if (!date) return false;
  const s = (D.slates || []).find((x) => x.date === date);
  return !s || (s.auto === true && !(s.games || []).length);
}

// Add a slate for every contest of the newest run on Top Shot's page that the
// dataset has no slate for yet (same rules as build_historic_run.py's merge):
// date = ET date of the contest lock, teams = the teams in its games, pool =
// every dataset player on those teams at his current RP. A slate this function
// added earlier follows Top Shot's games if they change (a postponed game).
// Slates from the roster paste keep their teams and players; they only gain the
// matchups, and only when the teams agree. Dated slates older than 30 days are
// dropped to keep the dataset small. Returns what changed.
export function mergeRunSlates(D, contests, { todayET } = {}) {
  const runs = contests.filter((c) => c.runId && c.locksAt);
  if (!runs.length) return { added: [], problems: ["no contests with a run id"] };
  const newest = runs.reduce((a, b) => (b.locksAt > a.locksAt ? b : a)).runId;
  const byTeam = {};
  for (const p of D.players || []) (byTeam[p.t || ""] ||= []).push(p.n);
  const have = new Map((D.slates || []).filter((s) => s.date).map((s) => [s.date, s]));
  const added = [], updated = [], problems = [];
  for (const c of runs.filter((x) => x.runId === newest)) {
    const date = contestDateET(c);
    if (!date) continue;
    if (todayET && date < todayET) continue; // past days never show as tabs
    const teams = [];
    for (const g of c.games) for (const id of [g.home, g.away]) {
      const ab = NBA_TEAM_IDS[id];
      if (!ab) { problems.push(`${date}: unmapped team id ${id}`); continue; }
      if (!teams.includes(ab)) teams.push(ab);
    }
    const players = [];
    for (const t of teams) {
      if (!byTeam[t]) problems.push(`${date}: no players in the dataset for ${t}`);
      players.push(...(byTeam[t] || []));
    }
    if (!players.length) { problems.push(`${date}: empty pool, no slate added`); continue; }
    teams.sort();
    const games = slateGames(c);
    const old = have.get(date);
    if (old) {
      const sameTeams = [...(old.teams || [])].sort().join() === teams.join();
      if (!sameTeams && old.auto !== true) { problems.push(`${date}: Top Shot's teams differ from the uploaded slate`); continue; }
      if (sameTeams && JSON.stringify(old.games || []) === JSON.stringify(games)) continue;
      if (!sameTeams) Object.assign(old, { teams, players });
      old.games = games;
      updated.push(date);
      continue;
    }
    const slate = { label: slateLabel(date), date, teams, players, games, auto: true };
    added.push(slate);
    have.set(date, slate);
  }
  if (added.length) {
    let slates = [...(D.slates || []), ...added];
    if (todayET) {
      const cutoff = new Date(Date.parse(`${todayET}T00:00:00Z`) - SLATE_KEEP_DAYS * 86400000).toISOString().slice(0, 10);
      slates = slates.filter((s) => !s.date || s.date >= cutoff);
    }
    D.slates = slates.sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  }
  return { run: newest, added: added.map((s) => s.date), updated, problems };
}

// runDay (optional) is the next game day of the run list; `missingRunDay` in the
// result says it still has no slate, i.e. Top Shot hasn't posted that run yet.
export async function syncRunSlates(env, contests, { validate, todayET, runDay = null, dryRun = false } = {}) {
  const D = await loadJSON(env, "fastbreak:historic:optimizer");
  if (!D) return { added: [], updated: [], problems: ["Historic optimizer data has not been uploaded yet"] };
  const r = mergeRunSlates(D, contests, { todayET });
  r.missingRunDay = needsSlate(D, runDay) ? runDay : null;
  if (r.added.length || (r.updated || []).length) {
    const problem = validate ? validate(D) : null;
    if (problem) throw new Error(`dataset failed validation after adding slates: ${problem}`);
    if (!dryRun) await saveJSON(env, "fastbreak:historic:optimizer", D);
  }
  return r;
}

// Daytime check, called from the NBA league tick (the Historic cron only runs
// overnight): reads Top Shot's page only while the next run day has no slate, so
// a run posted in the morning shows up within one tick instead of that evening.
export async function ensureRunDaySlate(env, { validate, todayET, runDay, fetchImpl = fetch } = {}) {
  const D = runDay ? await loadJSON(env, "fastbreak:historic:optimizer") : null;
  if (!D || !needsSlate(D, runDay)) return { action: "covered" };
  const contests = await fetchSchedule(env, fetchImpl);
  return { action: "synced", ...(await syncRunSlates(env, contests, { validate, todayET, runDay })) };
}

// Load one contest's box scores into the dataset. dryRun returns the preview
// without saving. Used by the cron tick and by the admin run route.
export async function ingestContest(env, contest, { validate, dryRun = false } = {}) {
  const D = await loadJSON(env, "fastbreak:historic:optimizer");
  if (!D) throw new Error("Historic optimizer data has not been uploaded yet");
  if ((D.boxScoreContests || []).includes(contest.id)) return { skipped: "already in dataset", contest: contest.id };
  const box = await fetchBoxScores(env, contest.id);
  const gotGames = (box.games || []).filter((g) => (g.teams || []).some((t) => (t.rows || []).length)).length;
  if (gotGames < contest.games.length) {
    throw new Error(`read ${gotGames} of ${contest.games.length} box scores${box.errors?.length ? ": " + box.errors.slice(0, 3).join("; ") : ""}`);
  }
  const before = JSON.parse(JSON.stringify(D));
  const { lines, ...result } = applyBoxScores(D, contest, box);
  const problem = validate ? validate(D) : null;
  if (problem) throw new Error(`dataset failed validation: ${problem}`);
  const record = buildResultsRecord(before, contest, { lines });
  if (!dryRun) {
    await saveJSON(env, "fastbreak:historic:optimizer", D);
    if (record.date) await saveJSON(env, HISTORIC_RESULTS_PREFIX + record.date, record);
  }
  return { contest: contest.id, name: contest.name, games: gotGames, ...result, resultsDate: record.date, dataTopLineup: record.dataTopLineup, dryRun };
}

export async function runHistoricAutoTick(env, { validate, now = Date.now(), fetchImpl = fetch, nextRunDay = null } = {}) {
  const state = (await loadJSON(env, HISTORIC_AUTO_STATE_KEY)) || { done: {}, attempts: {} };
  state.done ||= {};
  state.attempts ||= {};
  state.lastTickAt = new Date(now).toISOString();
  // Once per ET day, read the schedule even while sleeping, so a new run's days
  // show up as Historic tabs without anyone uploading slates. If the next run
  // day isn't on the page yet, the day doesn't count as synced: try again every
  // 15 minutes until it is (Top Shot often posts a run on its first morning).
  const todayET = new Date(now).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const runDay = nextRunDay ? nextRunDay(todayET) : null;
  const slateSyncDue = state.slatesSyncedOn !== todayET && !(state.slatesRetryAt && now < Date.parse(state.slatesRetryAt));
  if (state.waitUntil && now < Date.parse(state.waitUntil) && !slateSyncDue) {
    await saveJSON(env, HISTORIC_AUTO_STATE_KEY, state);
    return { action: "waiting", until: state.waitUntil };
  }

  let contests;
  try {
    contests = await fetchSchedule(env, fetchImpl);
    state.lastScheduleOkAt = state.lastTickAt;
  } catch (err) {
    if (slateSyncDue && state.waitUntil && now < Date.parse(state.waitUntil)) {
      // Keep the existing sleep; try the slate sync again on the next tick.
      state.lastError = `${state.lastTickAt} schedule: ${err.message}`.slice(0, 300);
      await saveJSON(env, HISTORIC_AUTO_STATE_KEY, state);
      return { action: "schedule-error", error: err.message };
    }
    state.lastError = `${state.lastTickAt} schedule: ${err.message}`.slice(0, 300);
    state.waitUntil = new Date(now + 30 * 60 * 1000).toISOString();
    await saveJSON(env, HISTORIC_AUTO_STATE_KEY, state);
    return { action: "schedule-error", error: err.message };
  }

  try {
    const sync = await syncRunSlates(env, contests, { validate, todayET, runDay });
    if (sync.missingRunDay) state.slatesRetryAt = new Date(now + 15 * 60 * 1000).toISOString();
    else { state.slatesSyncedOn = todayET; state.slatesRetryAt = null; }
    state.lastSlateSync = { at: state.lastTickAt, run: sync.run, added: sync.added, updated: sync.updated, missingRunDay: sync.missingRunDay, problems: (sync.problems || []).slice(0, 10) };
  } catch (err) {
    state.lastError = `${state.lastTickAt} slates: ${err.message}`.slice(0, 300);
  }

  // First run ever: everything already past its due time is history the
  // manual flow handled. Mark it, never backfill it.
  if (!state.startedAt) {
    state.startedAt = state.lastTickAt;
    for (const c of contests) if (dueAtMs(c) <= now) state.done[c.id] = { skipped: "ended before automation started" };
  }

  const pending = contests.filter((c) => !state.done[c.id] && c.locksAt);
  const due = pending.find((c) => dueAtMs(c) <= now && now - dueAtMs(c) < MAX_AGE_AFTER_LOCK_MS);
  let result = { action: "idle" };

  if (due) {
    const endsMs = (due.endsAt || 0) * 1000;
    if (!allFinal(due) && now < endsMs) {
      state.waitUntil = null; // check again next tick
      result = { action: "waiting-for-finals", contest: due.id };
    } else if ((state.attempts[due.id] || 0) >= MAX_BROWSER_ATTEMPTS) {
      state.done[due.id] = { failed: `gave up after ${MAX_BROWSER_ATTEMPTS} attempts`, lastError: state.lastError };
      result = { action: "gave-up", contest: due.id };
    } else {
      state.attempts[due.id] = (state.attempts[due.id] || 0) + 1;
      try {
        const r = await ingestContest(env, due, { validate });
        state.done[due.id] = { at: state.lastTickAt, ...r, unmatched: (r.unmatched || []).slice(0, 30) };
        state.lastOkAt = state.lastTickAt;
        state.lastError = null;
        result = { action: "ingested", ...r };
      } catch (err) {
        state.lastError = `${state.lastTickAt} ${due.id}: ${err.message}`.slice(0, 300);
        result = { action: "error", contest: due.id, error: err.message };
      }
    }
  }

  // Sleep until the next contest is due, so quiet ticks cost one KV read.
  if (result.action === "idle" || result.action === "ingested" || result.action === "gave-up") {
    const next = contests.filter((c) => !state.done[c.id] && dueAtMs(c) > now).sort((a, b) => dueAtMs(a) - dueAtMs(b))[0];
    // Re-read the schedule at least every 6 hours in case Top Shot moves a day.
    const wake = next ? Math.min(dueAtMs(next), now + 6 * 3600 * 1000) : now + 6 * 3600 * 1000;
    state.waitUntil = new Date(wake).toISOString();
    state.nextContest = next ? { id: next.id, name: next.name, dueAt: new Date(dueAtMs(next)).toISOString() } : null;
  }

  // Keep the log small: drop entries for contests no longer on the page.
  const live = new Set(contests.map((c) => c.id));
  for (const k of Object.keys(state.done)) if (!live.has(k) && Object.keys(state.done).length > 60) delete state.done[k];
  for (const k of Object.keys(state.attempts)) if (state.done[k]) delete state.attempts[k];

  await saveJSON(env, HISTORIC_AUTO_STATE_KEY, state);
  return result;
}

export async function historicAutoStatus(env) {
  const s = await loadJSON(env, HISTORIC_AUTO_STATE_KEY);
  if (!s) return { enabled: Boolean(env.BROWSER), started: false };
  const last = Object.entries(s.done || {}).filter(([, v]) => v.at).sort((a, b) => (a[1].at < b[1].at ? 1 : -1))[0];
  return {
    enabled: Boolean(env.BROWSER),
    started: true,
    lastTickAt: s.lastTickAt || null,
    lastOkAt: s.lastOkAt || null,
    lastError: s.lastError || null,
    lastSlateSync: s.lastSlateSync || null,
    nextContest: s.nextContest || null,
    lastIngested: last ? { contest: last[0], name: last[1].name, appended: last[1].appended, held: last[1].held, unmatched: last[1].unmatched } : null,
  };
}

// -- Backfill: exact Leverage Map points for games already loaded ------------------
//
// Games loaded before the Leverage Map fix carry the 1.5 turnover estimate. The
// backfill re-opens each loaded contest's page (newest first, one per cron tick,
// at most 10 a UTC day to stay inside Browser Run's free minutes) and swaps the
// estimate for the exact points. It matches a game by the player's stat line, so
// it only ever changes the one game it read. It stops once every player with 10+
// games has 10 exact ones, or after the newest 40 loaded contests. A player the
// map lacks keeps 1.5.
export const HISTORIC_BACKFILL_KEY = "fastbreak:historic:backfill";
const BACKFILL_TARGET = 10;
const BACKFILL_MAX_CONTESTS = 40;
const BACKFILL_PER_UTC_DAY = 10;

const sameLine = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Number(x) === Number(b[i]));

// Applies one contest's exact points to games already in the dataset. `claimed`
// (player name -> indices) keeps two contests from claiming the same game.
export function applyBackfill(dataset, box, claimed = {}) {
  const D = dataset;
  const codes = Array.isArray(D.statCodes) && D.statCodes.length ? D.statCodes : DEFAULT_CODES;
  const exact = new Map();
  for (const e of box.fbp || []) {
    const k = normalizeName(e.name);
    if (k && Number.isFinite(e.pts)) exact.set(k, e.pts);
  }
  const byName = new Map();
  for (const p of D.players) {
    const k = normalizeName(p.n);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(p);
  }
  const fixed = [];
  const noMatch = [];
  let noExact = 0;
  for (const game of box.games || []) {
    for (const team of game.teams || []) {
      for (const r of team.rows || []) {
        const key = normalizeName(r.name);
        if (!exact.has(key)) { noExact++; continue; }
        let cands = byName.get(key) || [];
        if (cands.length > 1 && team.abbr) cands = cands.filter((p) => p.t === team.abbr);
        const p = cands.length === 1 ? cands[0] : null;
        if (!p || !Array.isArray(p.s)) { noMatch.push(r.name); continue; }
        const line = codes.map((c) => statFor(c, r));
        const est = rescore(codes, line);
        const taken = new Set(claimed[p.n] || []);
        let idx = -1;
        for (let i = p.g.length - 1; i >= 0; i--) {
          if (!taken.has(i) && sameLine(p.s[i], line) && Math.abs(p.g[i] - est) < 0.05) { idx = i; break; }
        }
        if (idx < 0) { noMatch.push(r.name); continue; }
        p.g[idx] = exact.get(key);
        (claimed[p.n] ||= []).push(idx);
        fixed.push(p.n);
      }
    }
  }
  return { fixed, noMatch, noExact };
}

export async function runBackfillStep(env, { validate, now = Date.now() } = {}) {
  let st = await loadJSON(env, HISTORIC_BACKFILL_KEY);
  const D0 = await loadJSON(env, "fastbreak:historic:optimizer");
  if (!D0) return { action: "no-dataset" };
  if (!st) {
    // First tick after deploy: queue the loaded contests, newest first.
    st = { startedAt: new Date(now).toISOString(), queue: [...(D0.boxScoreContests || [])].reverse().slice(0, BACKFILL_MAX_CONTESTS), done: [], claimed: {}, counts: {}, days: {} };
  }
  if (st.finishedAt) return { action: "finished" };
  const day = new Date(now).toISOString().slice(0, 10);
  if ((st.days[day] || 0) >= BACKFILL_PER_UTC_DAY) return { action: "daily-limit" };
  // Done when the queue is empty, or every player with 10+ loaded games already has 10 exact ones.
  const everyoneHasTarget = () => D0.players.filter((p) => (p.g || []).length >= BACKFILL_TARGET).every((p) => (st.counts[p.n] || 0) >= BACKFILL_TARGET);
  if (!st.queue.length || (st.done.length && everyoneHasTarget())) {
    st.finishedAt = new Date(now).toISOString();
    await saveJSON(env, HISTORIC_BACKFILL_KEY, st);
    return { action: "finished" };
  }
  const id = st.queue[0];
  st.days[day] = (st.days[day] || 0) + 1;
  let entry;
  try {
    const box = await fetchBoxScores(env, id);
    const D = await loadJSON(env, "fastbreak:historic:optimizer"); // fresh copy right before the change
    const r = applyBackfill(D, box, st.claimed);
    if (r.fixed.length) {
      const problem = validate ? validate(D) : null;
      if (problem) throw new Error(`dataset failed validation: ${problem}`);
      await saveJSON(env, "fastbreak:historic:optimizer", D);
    }
    for (const n of r.fixed) st.counts[n] = (st.counts[n] || 0) + 1;
    entry = { contest: id, at: new Date(now).toISOString(), fixed: r.fixed.length, noMatch: r.noMatch.slice(0, 20), noExact: r.noExact, mapPlayers: (box.fbp || []).length };
    st.queue.shift();
  } catch (err) {
    entry = { contest: id, at: new Date(now).toISOString(), error: String(err.message || err).slice(0, 200) };
    st.attempts = st.attempts || {};
    st.attempts[id] = (st.attempts[id] || 0) + 1;
    if (st.attempts[id] >= 2) st.queue.shift(); // keep the estimate for this one
  }
  st.done.push(entry);
  st.done = st.done.slice(-60);
  await saveJSON(env, HISTORIC_BACKFILL_KEY, st);
  return { action: "backfilled", ...entry };
}

export async function backfillStatus(env) {
  const st = await loadJSON(env, HISTORIC_BACKFILL_KEY);
  if (!st) return { started: false };
  const counts = Object.values(st.counts || {});
  return {
    started: true,
    startedAt: st.startedAt,
    finishedAt: st.finishedAt || null,
    contestsDone: (st.done || []).length,
    contestsLeft: (st.queue || []).length,
    gamesFixed: counts.reduce((a, b) => a + b, 0),
    playersWithTenExact: counts.filter((c) => c >= BACKFILL_TARGET).length,
    last: (st.done || []).slice(-3),
  };
}
