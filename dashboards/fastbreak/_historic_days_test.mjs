// Checks the Historic day row against the Classic one, using the page's own code
// (no browser needed):
//   node dashboards/fastbreak/_historic_days_test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { __testables__ as T } from "../fastbreak-refresh/worker/index.js";

const html = readFileSync(fileURLToPath(new URL("./index.html", import.meta.url)), "utf8");
const cut = (from, to) => {
  const i = html.indexOf(from), j = html.indexOf(to, i);
  assert.ok(i >= 0 && j > i, `page code not found: ${from}`);
  return html.slice(i, j);
};
const src = [
  cut("let RUNS = {", "\n// "),
  cut("const runShape", "// Whole-season window"),
  cut("function earliestSelectableRunDate", "function initRunDays"),
  cut("function hxDayLabel", "function hxPrepare"),
].join("\n");
const clock = { dateStr: "", hour: 0 };
const page = new Function("etNow", "ymd", "hxTodayET", "hxEsc", "hx",
  `${src}; return { RUNS, runFor, earliestSelectableRunDate, hxDays, hxVisibleSlates, hxDefaultDay, hxDayLabel, hxGameTiles };`)(
  () => clock, (d) => d.toISOString().slice(0, 10), () => clock.dateStr, String, {});
const at = (dateStr, hour) => Object.assign(clock, { dateStr, hour });
// The dates Classic lists: the current run's days from the first selectable one.
const classic = () => { const first = page.earliestSelectableRunDate("NBA"); return page.runFor("NBA").runDates.filter((d) => d >= first); };

const run6 = page.RUNS.NBA.runs.find((r) => r.label === "Run 6");
const slate = (date) => ({ date, label: date, teams: ["BOS", "CLE"], players: [] });
const run5 = page.RUNS.NBA.runs.find((r) => r.label === "Run 5").runDates.map(slate);
const both = [...run5, ...run6.runDates.map(slate)];

// The page's fallback list and the Worker's list are the same.
assert.deepEqual(page.RUNS.NBA.runs, T.LEAGUES.NBA.runs);

// Dec 28 with nothing loaded for Run 6 (the bug): Run 6's days, never Dec 27 as today.
at("2026-12-28", 12);
let days = page.hxDays(run5);
assert.deepEqual(days.map((d) => d.date), run6.runDates);
assert.ok(days.every((d) => d.i === -1));
assert.deepEqual(page.hxDefaultDay(run5), { date: "2026-12-28", i: -1 });
assert.equal(page.hxDayLabel(days[0]), "Day 1 - Dec 28");
assert.match(page.hxGameTiles(undefined), /once Top Shot posts this day/);

// Loaded: from 10 AM ET the two day rows are identical on every day of the season's runs.
for (const r of page.RUNS.NBA.runs) for (const d of r.runDates) {
  at(d, 10);
  assert.deepEqual(page.hxDays(both).map((x) => x.date), classic(), d);
}
// Before 10 AM ET yesterday is still listed, and the row opens on today.
at("2026-12-30", 1);
assert.deepEqual(page.hxDays(both).map((d) => d.date), classic());
assert.equal(page.hxDefaultDay(both).date, "2026-12-30");
assert.equal(both[page.hxDefaultDay(both).i].date, "2026-12-30");
// Just after midnight on a run's first day the new run is already open.
at("2026-12-28", 0);
assert.equal(page.hxDefaultDay(both).date, "2026-12-28");
assert.equal(page.hxDays(both)[0].date, "2026-12-27");
// An off day opens on the next game day.
at("2026-12-24", 12);
assert.equal(page.hxDefaultDay(both).date, "2026-12-25");
// After the last run: the last slate, as before. Undated files list every slate.
at("2027-06-01", 12);
assert.deepEqual(page.hxVisibleSlates(both), [both.length - 1]);
assert.deepEqual(page.hxVisibleSlates([{ label: "a" }, { label: "b" }]), [0, 1]);
assert.equal(page.hxDefaultDay([{ label: "a" }, { label: "b" }]).i, 1);

// Same tile text as Classic; slates without matchups list their teams.
const startsAt = Date.parse("2026-12-29T00:30:00Z") / 1000;
const time = T.formatGameTime({ status: "pre", datetime: "2026-12-29T00:30:00Z" });
const tiles = page.hxGameTiles({ teams: ["NOP", "TOR"], games: [{ away: "NOP", home: "TOR", startsAt }] });
assert.ok(tiles.includes("NOP @ TOR") && tiles.replace(/\u202f/g, " ").includes(time.replace(/\u202f/g, " ")), `${tiles} vs ${time}`);
assert.equal(page.hxGameTiles({ teams: ["NOP", "TOR"] }).match(/game-tile/g).length, 2);

// Worker: the next run day it needs a slate for.
assert.equal(T.nextRunDay("NBA", "2026-12-24"), "2026-12-25");
assert.equal(T.nextRunDay("NBA", "2026-12-28"), "2026-12-28");
assert.equal(T.nextRunDay("NBA", "2027-06-01"), null);
console.log("historic day row: all checks passed");
