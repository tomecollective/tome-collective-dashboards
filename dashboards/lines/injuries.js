// Injury adjustment for the NBA number (Dec 31, 2026; test in backtest-injuries-2026.md).
//
// The rule, in one sentence: a missing regular costs his team one point for every ten he averages, scaled by the share of
// the team's games he has played, because the games he missed are already in the team's rating.
//
//   side  = 0.1 x points per game x (chance he plays tonight - share of the team's games he has played), summed per team
//   total = 0.05 x the same sum, counting only players who are missing
//
// "Regular" means 10+ points a game. The difference works both ways: a star who missed half the season and is back adds
// half his worth. A player traded away counts as missing for his old team, whose rating still has him in it. Everything here is pure (no network), so the test and the Worker run the same code.

export const INJURY = {
  perPoint: 0.1,       // side points per point of scoring average
  totalPerPoint: 0.05, // total points per point of scoring average, missing players only
  minPpg: 10,          // regulars only
  minGames: 3,         // a scoring average on fewer games than this is noise
  cap: 5,              // most one team can move, side points
  feedMaxAgeHours: 12, // an older injury list is not used
  boxMaxLagDays: 3,    // box scores this far behind are not used
  recentGames: 3,      // an unlisted player who missed this many straight games is unclear, not back
};

// Chance he plays, from the listed status. Questionable 50, doubtful 25 and probable 75 are the NBA's own definitions.
// Day-to-day is the feed's catch-all, so it counts as questionable.
export function playChance(status) {
  const s = String(status || "").toLowerCase().trim();
  if (!s || /^(active|available|healthy)/.test(s)) return 1;
  if (/^out|^ofs|season|suspen|not with team|g league|injured reserve/.test(s)) return 0;
  if (/doubtful/.test(s)) return 0.25;
  if (/probable/.test(s)) return 0.75;
  if (/questionable|day-to-day|day to day|\bdtd\b|\bgtd\b|game.time/.test(s)) return 0.5;
  return null; // a word we have not seen: leave him out of the math and say so
}

const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);

// team: { gp, dates: [last game dates], players: { id: { name, gp, pts, last } } } from the season's box scores.
// listed: { id: { status, note } } from the injury feed. elsewhere(id): the team he has played for since, if he was traded.
export function teamAdjustment(team, listed, elsewhere = () => null, k = INJURY) {
  let side = 0, total = 0;
  const players = [], unclear = [];
  for (const [id, p] of Object.entries(team?.players || {})) {
    const ppg = p.gp ? p.pts / p.gp : 0;
    if (p.gp < k.minGames || ppg < k.minPpg || !team.gp) continue;
    const traded = !!elsewhere(id);
    const entry = traded ? { status: "Traded" } : listed[id], chance = traded ? 0 : playChance(entry?.status);
    const share = Math.min(1, p.gp / team.gp);
    if (chance === null) { unclear.push({ name: p.name, status: entry.status, why: "status not recognized" }); continue; }
    // Not listed, but he has not played lately (traded, sent down, away from the team). Give no credit for a return on a guess.
    const recent = (team.dates || []).slice(-k.recentGames);
    if (!entry && recent.length === k.recentGames && p.last < recent[0]) { unclear.push({ name: p.name, status: null, why: "not on the injury list, but missed the last few games" }); continue; }
    const pts = k.perPoint * ppg * (chance - share);
    side += pts;
    if (chance < 1 && pts < 0) total += k.totalPerPoint * ppg * (chance - share);
    if (entry || Math.abs(pts) >= 0.5) players.push({ name: p.name, status: entry?.status || "Playing", chance, ppg: r1(ppg), games: p.gp, team_games: team.gp, share_played: r2(share), points: r1(pts) });
  }
  const capped = Math.max(-k.cap, Math.min(k.cap, side));
  players.sort((a, b) => a.points - b.points);
  return { side: r1(capped), total: r1(Math.max(-k.cap / 2, total)), uncapped: r1(side), capped: capped !== side, players, unclear };
}

// Fold one finished day of BALLDONTLIE box-score rows into the season totals. Rows with no minutes are not games played.
export function addBoxScores(totals, date, rows, abbr) {
  const played = {};
  for (const r of rows) {
    const t = abbr(r.team), id = r.player?.id;
    if (!t || id == null) continue;
    played[t] ||= true;
    if (!(parseFloat(r.min) > 0)) continue;
    const T = (totals.teams[t] ||= { gp: 0, dates: [], players: {} });
    const P = (T.players[id] ||= { name: `${r.player.first_name || ""} ${r.player.last_name || ""}`.trim(), gp: 0, pts: 0, last: null });
    P.gp += 1; P.pts += r.pts || 0; P.last = date;
    (totals.now ||= {})[id] = t; // the last team he played for
  }
  for (const t of Object.keys(played)) { const T = (totals.teams[t] ||= { gp: 0, dates: [], players: {} }); T.gp += 1; T.dates = [...T.dates, date].slice(-10); }
  totals.through = date;
  return totals;
}

// The team a player left `t` for, or null. He left if his last game was for another team, or if the current roster has him on a
// team he hasn't played for yet (a trade before his first game). A roster that names a team he already played for is an old copy.
export function newTeam(totals, roster) {
  return (id, t) => {
    const last = totals?.now?.[id];
    if (last && last !== t) return last;
    const r = roster?.[id];
    return r && r !== t && !totals?.teams?.[r]?.players?.[id] ? r : null;
  };
}

// Why the adjustment can't be trusted for this date, or null when it can.
export function injuryProblem({ totals, feed, date, now }, k = INJURY) {
  if (!totals?.through) return "no box scores yet";
  // checked: the last day known to be complete, games or not, so a break in the schedule isn't read as missing data
  const checked = totals.checked > totals.through ? totals.checked : totals.through;
  const dayBefore = (Date.parse(date + "T00:00:00Z") - Date.parse(checked + "T00:00:00Z")) / 864e5;
  if (dayBefore < 1) return "past date: the injury list is only kept for upcoming games";
  if (dayBefore > k.boxMaxLagDays + 1) return `box scores stop at ${totals.through}`;
  if (!feed?.at) return "no injury list";
  if ((now - Date.parse(feed.at)) / 36e5 > k.feedMaxAgeHours) return `injury list is from ${feed.at}`;
  return null;
}
