import { test } from "node:test";
import assert from "node:assert/strict";
import { HEALTH_DEFAULTS, median, measureCards, healthMetrics, ageGradientVerdict, breadthSeries } from "../../shared/health.js";

const card = (key, opts) => ({
  key, set_name: opts.set || "s", era: opts.era, release_date: opts.release,
  history: (opts.pairs || []).map(([date, price]) => ({ date, price })),
});
// A card that moves from `a` to `b` across the 7-day window ending 2026-12-08.
const move = (key, a, b, opts = {}) =>
  card(key, { ...opts, pairs: [["2026-12-01", a], ["2026-12-08", b]] });

test("median handles even and odd lengths", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
});

test("the price floor is applied at the CLOSE, not the open", () => {
  // A card falling from $12 to $8 must still be counted -- screening on the
  // opening price would drop the worst performers and flatter breadth.
  const falling = move("falls-through", 12, 8);
  const rows = measureCards([falling], "2026-12-08");
  assert.equal(rows.length, 0, "below the floor at the close, so out");

  const risingIn = move("rises-in", 8, 12);
  assert.equal(measureCards([risingIn], "2026-12-08").length, 1, "above the floor at the close, so in");
});

test("breadth counts advancers against everything measured", () => {
  const cards = [move("a", 100, 110), move("b", 100, 90), move("c", 100, 90), move("d", 100, 90)];
  const h = healthMetrics(cards, "2026-12-08");
  assert.equal(h.measured, 4);
  assert.equal(h.advancers, 1);
  assert.equal(h.decliners, 3);
  assert.equal(h.breadth_rising_pct, 25);
  assert.equal(h.declining_pct, 75);
});

test("median change is robust to one wild card", () => {
  const cards = [move("a", 100, 99), move("b", 100, 99), move("c", 100, 99), move("d", 100, 400)];
  const h = healthMetrics(cards, "2026-12-08");
  assert.equal(h.median_change_pct, -1, "three cards at -1% set the median, not the +300% outlier");
});

test("age buckets are computed against the cutoff, not today", () => {
  const cards = [
    move("new", 100, 95, { release: "2026-09-01" }),   // ~3 months old at cutoff
    move("old", 100, 99, { release: "2016-02-01" }),   // ~10.8 years
  ];
  const h = healthMetrics(cards, "2026-12-08");
  const labels = h.by_age.map((b) => b.label);
  assert.ok(labels.includes("Under 1 year"));
  assert.ok(labels.includes("Over 8 years"));
  const young = h.by_age.find((b) => b.label === "Under 1 year");
  assert.equal(young.median, -5);
});

test("the gradient verdict separates digestion from inversion", () => {
  // Newest worst, improving with age: supply digestion.
  const digesting = [
    { label: "Under 1 year", median: -3.0 }, { label: "1 to 2 years", median: -1.8 },
    { label: "2 to 4 years", median: -1.0 }, { label: "4 to 8 years", median: -0.4 },
  ];
  assert.equal(ageGradientVerdict(digesting).verdict, "supply digestion");

  // Oldest worst: not a supply story.
  const inverted = [
    { label: "Under 1 year", median: -0.4 }, { label: "1 to 2 years", median: -1.0 },
    { label: "2 to 4 years", median: -2.0 }, { label: "4 to 8 years", median: -3.0 },
  ];
  assert.equal(ageGradientVerdict(inverted).verdict, "inverted");

  const flat = [{ label: "a", median: -1 }, { label: "b", median: -1.1 }, { label: "c", median: -0.9 }];
  assert.equal(ageGradientVerdict(flat).verdict, "flat");

  assert.equal(ageGradientVerdict([{ label: "a", median: -1 }]).verdict, "insufficient");
});

test("price tiers split the chase-leads read", () => {
  const cards = [move("cheap", 12, 11), move("mid", 60, 57), move("dear", 800, 760)];
  const h = healthMetrics(cards, "2026-12-08");
  assert.deepEqual(h.by_price_tier.map((t) => t.label),
    ["$10 to $25", "$25 to $100", "$500 and up"]);
  assert.equal(h.by_price_tier.find((t) => t.label === "$500 and up").cards, 1);
});

test("activity is reported alongside breadth", () => {
  // Two cards repricing daily, one republishing the same number.
  const daily = (key, base) => card(key, { pairs: Array.from({ length: 31 }, (_, i) =>
    [new Date(Date.UTC(2026, 10, 8) + i * 86400000).toISOString().slice(0, 10), base + i]) });
  const stuck = (key, base) => card(key, { pairs: Array.from({ length: 31 }, (_, i) =>
    [new Date(Date.UTC(2026, 10, 8) + i * 86400000).toISOString().slice(0, 10), base]) });
  const h = healthMetrics([daily("a", 100), daily("b", 200), stuck("c", 300)], "2026-12-08");
  assert.ok(h.median_reprices_30d >= 20, "the two live cards set the median");
  assert.ok(h.quiet_share_pct > 0, "the stuck card shows up as quiet");
});

test("cards with no usable history are tracked but not measured", () => {
  const cards = [move("ok", 100, 99), card("empty", { pairs: [] })];
  const h = healthMetrics(cards, "2026-12-08");
  assert.equal(h.tracked, 2);
  assert.equal(h.measured, 1);
});

test("a noisy set of buckets is 'mixed', not 'inverted'", () => {
  // The shape the live endpoint actually returned on 9 December. It is not
  // sloping in either direction, and calling it inverted would tell readers the
  // collector base is eroding on a week when nothing of the kind happened.
  const noisy = [
    { label: "Under 1 year", median: 1.82 }, { label: "1 to 2 years", median: -0.61 },
    { label: "2 to 4 years", median: 0.65 }, { label: "4 to 8 years", median: 0.06 },
    { label: "Over 8 years", median: 0 },
  ];
  assert.equal(ageGradientVerdict(noisy).verdict, "mixed");
});

test("breadthSeries tracks the share rising, day by day", () => {
  const days = Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString().slice(0, 10));
  // Two cards climbing, one falling. Breadth should read 2 of 3 rising.
  const mk = (key, from, to) => ({
    key, set_name: "s",
    history: days.map((d, i) => ({ date: d, price: from + ((to - from) * i) / (days.length - 1) })),
  });
  const series = breadthSeries([mk("a", 100, 120), mk("b", 100, 110), mk("c", 100, 80)], days);
  assert.equal(series.length, days.length - 7, "the first seven days have no window behind them");
  const last = series[series.length - 1];
  assert.equal(last.measured, 3);
  assert.equal(last.breadth_rising_pct, 66.7);
  assert.equal(last.declining_pct, 33.3);
});

test("breadthSeries carries price forward across gaps", () => {
  const days = Array.from({ length: 10 }, (_, i) =>
    new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString().slice(0, 10));
  // One point at the start, one at the end. Every day between must still be
  // measured, carrying the last known price, not dropped.
  const sparse = { key: "sparse", set_name: "s",
    history: [{ date: days[0], price: 100 }, { date: days[9], price: 90 }] };
  const series = breadthSeries([sparse], days);
  assert.ok(series.every((p) => p.measured === 1), "every day in the series is measured");
  assert.equal(series[series.length - 1].median_change_pct, -10);
});
