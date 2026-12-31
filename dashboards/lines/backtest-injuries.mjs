// Test of the injury adjustment on this season's NBA games: `node dashboards/lines/backtest-injuries.mjs GAMES.json [--tune]`. A second to run.
// Runs the Worker's own rule (injuries.js) over a file of games. The file is not in this repository, because who was expected
// to play comes from licensed projections. backtest-injuries-2026.md says how to build it.
import { readFileSync } from "node:fs";
import { teamAdjustment, INJURY } from "./injuries.js";
const games = JSON.parse(readFileSync(process.argv[2]));
const SPLIT = "2026-12-13"; // tuned on games before this date, held out from it on
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const pm = (a) => { const m = mean(a); return `${m >= 0 ? "+" : ""}${m.toFixed(2)} ± ${Math.sqrt(mean(a.map((x) => (x - m) ** 2)) / a.length).toFixed(2)}`; };
// [name, points per game, games played, 1 expected to play | 0 not | 2 traded away]
function adj(t, k) {
  const team = { gp: t.gp, dates: [], players: {} }, listed = {}, gone = new Set();
  t.p.forEach(([name, ppg, gp, st], i) => { team.players[i] = { name, gp, pts: ppg * gp, last: "" }; if (st === 0) listed[i] = { status: "Out" }; if (st === 2) gone.add(String(i)); });
  return teamAdjustment(team, listed, (id) => gone.has(id), k);
}
const tier = (e, th) => (Math.abs(e) >= 2 * th ? "Strong" : Math.abs(e) >= th ? "Lean" : "Toss-up");
export function run(k, sel) {
  const out = { gap: [], miss: [], tgap: [], tmiss: [], clv: [], tclv: [], side: {}, total: {} };
  const rec = (o, t, w) => { for (const key of [t, "All"]) { (o[key] ||= [0, 0])[w ? 0 : 1]++; } };
  for (const g of games.filter(sel)) {
    const h = k ? adj(g.t[g.h], k) : { side: 0, total: 0 }, a = k ? adj(g.t[g.a], k) : { side: 0, total: 0 };
    const m = -g.ours + h.side - a.side, act = g.hs - g.as, tot = g.ourt + h.total + a.total, pts = g.hs + g.as;
    out.gap.push(Math.abs(-g.close - m)); out.miss.push(Math.abs(act - m));
    const e = m + g.pick, home = e >= 0; if (act + g.pick) rec(out.side, tier(e, 2.5), act + g.pick > 0 === home);
    out.clv.push((g.pick - g.close) * (home ? 1 : -1));
    if (g.closet != null && g.pickt != null) {
      out.tgap.push(Math.abs(g.closet - tot)); out.tmiss.push(Math.abs(pts - tot));
      const e2 = tot - g.pickt, over = e2 >= 0; if (pts - g.pickt) rec(out.total, tier(e2, 4), pts > g.pickt === over);
      out.tclv.push((g.closet - g.pickt) * (over ? 1 : -1));
    }
  }
  return out;
}
const show = (o) => ["Strong", "Lean", "Toss-up", "All"].map((t) => `${t} ${(o[t] || [0, 0]).join("-")}`).join(", ");
const sets = [["Tuning, Nov 19 to Dec 12", (g) => g.d < SPLIT], ["Held out, Dec 13 to 30", (g) => g.d >= SPLIT], ["All", () => true]];
for (const [name, sel] of sets) {
  const b = run(null, sel), n = run(INJURY, sel);
  console.log(`\n${name}: ${b.gap.length} games. The closing line missed the final by ${mean(games.filter(sel).map((g) => Math.abs(g.hs - g.as + g.close))).toFixed(2)}`);
  for (const [lab, key] of [["side, distance from the closing line", "gap"], ["side, miss against the final", "miss"], ["side, closing-line value", "clv"], ["total, distance from the closing line", "tgap"], ["total, miss against the final", "tmiss"], ["total, closing-line value", "tclv"]])
    console.log(`  ${lab.padEnd(40)} before ${mean(b[key]).toFixed(2).padStart(6)}  after ${mean(n[key]).toFixed(2).padStart(6)}  change ${pm(n[key].map((x, i) => x - b[key][i]))}`);
  console.log(`  side record   before ${show(b.side)}\n                after  ${show(n.side)}\n  total record  before ${show(b.total)}\n                after  ${show(n.total)}`);
}
if (process.argv.includes("--tune")) {
  console.log("\npoints per point scored: tuning gap / held-out gap / tuning miss / held-out miss");
  for (const perPoint of [0, 0.05, 0.075, 0.1, 0.125, 0.15, 0.2]) { const k = { ...INJURY, perPoint, totalPerPoint: perPoint / 2 }, [a, b] = [run(k, sets[0][1]), run(k, sets[1][1])];
    console.log(`  ${perPoint.toFixed(3)}  ${mean(a.gap).toFixed(2)} / ${mean(b.gap).toFixed(2)} / ${mean(a.miss).toFixed(2)} / ${mean(b.miss).toFixed(2)}   total gap ${mean(a.tgap).toFixed(2)} / ${mean(b.tgap).toFixed(2)}`); }
}
