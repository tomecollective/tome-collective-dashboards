// Market health metrics for the Tome Vault dashboards.
//
// WHY THIS IS SEPARATE FROM THE INDEX. The index answers "what is the level",
// over fifty screened constituents. These answer "what is happening", over the
// whole tracked pool. They are different questions and they want different
// populations: an index needs liquid, comparable constituents, while breadth
// needs every card you can see, thin ones included -- a card that stopped
// repricing is itself information about the market going still.
//
// A level alone is a weak health signal, and the Chase 50 proved it: through
// November it was being held up and knocked about by four cards while the median
// card ground quietly down. Breadth is what catches that. In equities the same
// divergence -- index flat, advance/decline line rotting -- is the classic
// distribution tell.
//
// THE THREE QUESTIONS THESE ANSWER
//
//   How widespread is it?   breadth: the share of cards rising.
//   Which shelf is it on?   age buckets: supply digestion looks like a clean
//                           gradient with the newest sets worst. Demand leaving
//                           looks like the gradient inverting.
//   Is anyone trading?      reprice frequency. A price falling on heavy
//                           repricing is sellers competing; the same fall on
//                           light repricing is drift with nobody home. Those
//                           feel identical on a chart and are different markets.
//
// Pure functions over cards carrying history. No fetch, no env. See
// health.test.mjs.

import { cleanHistory, priceAsOf, repriceCount } from "./index-math.js";

export const HEALTH_DEFAULTS = {
  WINDOW_DAYS: 7,
  PRICE_FLOOR_USD: 10,
  // Buckets in days. Chosen to separate the sets still being opened from the
  // ones that have found a level; the boundaries match how collectors actually
  // talk about product ("this year's", "last year's", "older").
  AGE_BUCKETS: [
    { label: "Under 1 year", maxDays: 365 },
    { label: "1 to 2 years", maxDays: 730 },
    { label: "2 to 4 years", maxDays: 1460 },
    { label: "4 to 8 years", maxDays: 2920 },
    { label: "Over 8 years", maxDays: Infinity },
  ],
  // Price tiers, for the chase-leads-the-market read. If the top tier falls
  // while the mid holds, that is speculation leaving the top. If the mid falls
  // while the top holds, the collector base underneath is eroding, which is the
  // more serious of the two.
  PRICE_TIERS: [
    { label: "$10 to $25", min: 10, max: 25 },
    { label: "$25 to $100", min: 25, max: 100 },
    { label: "$100 to $500", min: 100, max: 500 },
    { label: "$500 and up", min: 500, max: Infinity },
  ],
};

const addDays = (d, n) =>
  new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

export function median(values) {
  const v = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/**
 * Per-card change over the window, for every card that can be measured at both
 * ends and clears the floor at the close.
 *
 * The floor is applied at the CLOSE, not the open, so a card that falls through
 * it is still counted on the way down. Screening on the opening price would
 * quietly drop the worst performers out of a breadth number -- survivorship
 * bias pointed in the most flattering possible direction.
 */
export function measureCards(cards, asOf, config = HEALTH_DEFAULTS) {
  const from = addDays(asOf, -config.WINDOW_DAYS);
  const out = [];
  for (const c of cards) {
    const hist = cleanHistory(c.history);
    if (!hist.length) continue;
    const start = priceAsOf(hist, from);
    const end = priceAsOf(hist, asOf);
    if (start === null || end === null || start === 0) continue;
    if (end < config.PRICE_FLOOR_USD) continue;
    out.push({
      key: c.key,
      set_name: c.set_name,
      era: c.era,
      release_date: c.release_date,
      price: end,
      changePct: ((end - start) / start) * 100,
      reprices: repriceCount(hist, asOf),
    });
  }
  return out;
}

function summarise(rows) {
  if (!rows.length) return { cards: 0, median: null, decliningPct: null, up: 0, down: 0, flat: 0 };
  const up = rows.filter((r) => r.changePct > 0).length;
  const down = rows.filter((r) => r.changePct < 0).length;
  return {
    cards: rows.length,
    median: round2(median(rows.map((r) => r.changePct))),
    decliningPct: round1((down / rows.length) * 100),
    up,
    down,
    flat: rows.length - up - down,
  };
}

/**
 * Breadth and its decomposition.
 *
 * `asOfRelease` lets the age buckets be computed against the cutoff rather than
 * the wall clock, so a backfilled series puts each card in the bucket it was
 * actually in at the time instead of the one it is in today.
 */
export function healthMetrics(cards, asOf, config = HEALTH_DEFAULTS) {
  const rows = measureCards(cards, asOf, config);
  const overall = summarise(rows);

  const byEra = {};
  for (const r of rows) {
    if (!r.era) continue;
    (byEra[r.era] = byEra[r.era] || []).push(r);
  }

  const asOfMs = new Date(`${asOf}T00:00:00Z`).getTime();
  const ageOf = (r) =>
    r.release_date ? (asOfMs - new Date(`${r.release_date}T00:00:00Z`).getTime()) / 86400000 : null;

  const ageBuckets = config.AGE_BUCKETS.map((b) => ({ label: b.label, maxDays: b.maxDays, rows: [] }));
  for (const r of rows) {
    const age = ageOf(r);
    if (age === null) continue;
    const bucket = ageBuckets.find((b) => age <= b.maxDays);
    if (bucket) bucket.rows.push(r);
  }

  const priceTiers = config.PRICE_TIERS.map((t) => ({
    label: t.label,
    rows: rows.filter((r) => r.price >= t.min && r.price < t.max),
  }));

  const reprices = rows.map((r) => r.reprices);

  return {
    as_of: asOf,
    window_days: config.WINDOW_DAYS,
    price_floor: config.PRICE_FLOOR_USD,
    measured: overall.cards,
    tracked: cards.length,
    // The headline three.
    breadth_rising_pct: overall.cards ? round1((overall.up / overall.cards) * 100) : null,
    median_change_pct: overall.median,
    declining_pct: overall.decliningPct,
    advancers: overall.up,
    decliners: overall.down,
    unchanged: overall.flat,
    // Activity. Published alongside breadth because the same fall means
    // different things at different levels of it.
    median_reprices_30d: median(reprices),
    quiet_share_pct: overall.cards
      ? round1((reprices.filter((n) => n < 10).length / overall.cards) * 100)
      : null,
    by_era: Object.fromEntries(Object.entries(byEra).map(([k, v]) => [k, summarise(v)])),
    by_age: ageBuckets.filter((b) => b.rows.length).map((b) => ({ label: b.label, ...summarise(b.rows) })),
    by_price_tier: priceTiers.filter((t) => t.rows.length).map((t) => ({ label: t.label, ...summarise(t.rows) })),
  };
}

/**
 * Breadth, day by day.
 *
 * WHY A SERIES AND NOT A NUMBER. Breadth earns its keep by DIVERGING from the
 * level. An index drifting sideways while the share of rising cards rots is a
 * market being held up by a few names, and that is precisely what the Chase 50
 * was doing all autumn -- four cards carrying a level while the median card
 * ground down. One breadth reading cannot show that. Two lines on one chart can,
 * and nobody else in the hobby draws it.
 *
 * Built from a carry-forward price matrix rather than by calling measureCards()
 * once per date: that would rescan every card's history for every day, which on
 * 355 cards and 191 days is tens of millions of comparisons inside a Worker
 * invocation. This walks each history once.
 */
export function breadthSeries(cards, dates, config = HEALTH_DEFAULTS) {
  if (!dates.length) return [];
  const dateIndex = new Map(dates.map((d, i) => [d, i]));
  const rows = [];

  for (const c of cards) {
    const hist = cleanHistory(c.history);
    if (!hist.length) continue;
    const levels = new Array(dates.length).fill(null);
    let last = null;
    let h = 0;
    for (let t = 0; t < dates.length; t++) {
      while (h < hist.length && hist[h].date <= dates[t]) {
        last = hist[h].price;
        h += 1;
      }
      levels[t] = last;
    }
    rows.push(levels);
  }

  const window = config.WINDOW_DAYS;
  const out = [];
  for (let t = 0; t < dates.length; t++) {
    const back = t - window;
    if (back < 0) continue;
    let up = 0, down = 0, measured = 0;
    const changes = [];
    for (const levels of rows) {
      const a = levels[back];
      const b = levels[t];
      if (a === null || b === null || a === 0) continue;
      if (b < config.PRICE_FLOOR_USD) continue;
      measured += 1;
      const pct = ((b - a) / a) * 100;
      changes.push(pct);
      if (pct > 0) up += 1;
      else if (pct < 0) down += 1;
    }
    out.push({
      date: dates[t],
      measured,
      breadth_rising_pct: measured ? round1((up / measured) * 100) : null,
      declining_pct: measured ? round1((down / measured) * 100) : null,
      median_change_pct: round2(median(changes)),
    });
  }
  return out;
}

/**
 * Is the age gradient intact?
 *
 * Supply digestion: newest sets fall hardest, monotonically. Demand leaving:
 * the gradient flattens or inverts. Reported as a verdict rather than left for
 * a reader to eyeball, because the distinction is the whole point of the table.
 */
export function ageGradientVerdict(byAge) {
  const withData = byAge.filter((b) => b.median !== null);
  if (withData.length < 3) return { verdict: "insufficient", detail: "fewer than three buckets measured" };
  const medians = withData.map((b) => b.median);
  const spread = medians[medians.length - 1] - medians[0];

  // BOTH verdicts require the gradient to actually be a gradient. An earlier
  // version asked only whether the oldest bucket differed from the youngest,
  // which called [+1.82, -0.61, +0.65, +0.06, 0.00] "inverted" -- a sequence
  // that is not sloping in any direction, just noisy. Reading a trend into that
  // is how a dashboard tells a reader the collector base is eroding on a week
  // when nothing of the kind happened.
  const rising = medians.every((m, i) => i === 0 || m >= medians[i - 1]);
  const falling = medians.every((m, i) => i === 0 || m <= medians[i - 1]);

  if (rising && spread > 0.5) {
    return { verdict: "supply digestion", detail: "newest sets falling hardest, gradient intact", spread: round2(spread) };
  }
  if (falling && spread < -0.5) {
    return { verdict: "inverted", detail: "older sets falling harder than new -- not a supply story", spread: round2(spread) };
  }
  if (Math.abs(spread) > 0.5) {
    return { verdict: "mixed", detail: "buckets differ but do not slope with age", spread: round2(spread) };
  }
  return { verdict: "flat", detail: "no meaningful gradient by age", spread: round2(spread) };
}

const round1 = (n) => (n === null ? null : Math.round(n * 10) / 10);
const round2 = (n) => (n === null ? null : Math.round(n * 100) / 100);
