// Index construction for the Tome Vault chase indices.
//
// WHY THIS REPLACES THE OLD MATH. The index was a straight sum of its fifty
// constituents' prices. Three consequences, all observed in production:
//
//   1. CONCENTRATION. The largest holding, Latias & Latios GX 170/181, is
//      ~$4,806 of a ~$36,700 level -- 13% of the index in one card. The top ten
//      are 47%. A price-weighted index gives the most expensive card the loudest
//      vote for no reason anyone chose.
//
//   2. THIN QUOTES READ AS MARKET MOVES. That card reprices about four times a
//      month. It prints the identical number for six days, drops hundreds when
//      one listing moves, then returns to the cent. Every anomaly on the 30-day
//      chart traces to it: -$825 on 19 Nov, -$852 on 30 Nov, -$360 on 8 Dec,
//      +$307 on 9 Dec, each between 82% and 102% of the index's whole move.
//
//   3. TURNOVER MOVES THE LEVEL. With no divisor, a card entering or leaving
//      shifts the level by its full price. The three 30th Celebration RGB Mews
//      clear the ninety-day gate on 15 December 2026 carrying $11,544 between
//      them: a +31.4% day on which nothing happens in the market.
//
// WHAT THIS DOES INSTEAD. A chain-linked, equal-weighted, trimmed-mean return
// index -- the same family as every modern equity index, and the same robust
// central tendency the Cleveland Fed's Median CPI uses for the same reason.
//
//   level(d) = level(d-1) x (1 + trimmedMean(returns of cards held on BOTH days))
//
// The "both days" clause is what makes turnover free: a card entering votes from
// its second day, never its first, so the Mews arrive at +0.00%. Measured on the
// November snapshot, trimming cuts daily volatility from 0.512% to 0.124% and
// drops the worst single day from +1.71% -- a day on which the MEDIAN card moved
// 0.00% -- to -0.24%.
//
// A chain-linked index is also what makes the cross-game overlay possible: three
// games rebased to a common 100 are comparable, three price sums are not.
//
// Nothing here fetches. Pure functions over cards that already carry history, so
// the whole thing is testable without the network. See index-math.test.mjs.

export const INDEX_DEFAULTS = {
  CONSTITUENTS: 50,
  // Drop this fraction from EACH tail before averaging. At 50 cards, 0.10 means
  // the five biggest gains and five biggest falls sit out each day. The median
  // is marginally more robust but too blunt: it printed exactly 0.00% on three
  // of the six largest days in the backtest, including days the market really
  // was drifting. The trim keeps breadth and discards soloists.
  TRIM_FRACTION: 0.10,
  // Liquidity screen. RECALIBRATED 10 December 2026, and the first number was
  // wrong in an instructive way.
  //
  // It was set to 15 -- half of the 24-reprices-in-30-days median of the broad
  // $10-and-up universe. But that universe is mostly cheap cards, and the index
  // is made of the opposite. Measured against the real top holdings, five of the
  // nine largest reprice far less often than that:
  //
  //   Dialga EX 122              0.07      Gengar & Mimikyu GX 165    0.29
  //   M Rayquaza EX 98           0.18      Umbreon VMAX 215           0.50
  //   Magikarp & Wailord GX 161  0.21      Gengar VMAX 271            0.54
  //   Latias & Latios GX 170     0.25      Rayquaza VMAX 218          0.61
  //                                        Umbreon ex 161             0.64
  //
  // A screen at 0.5 would have thrown out more than half the top of the index,
  // including most of what makes it a CHASE index. Expensive cards trade rarely;
  // that is what expensive means.
  //
  // So the screen's job is narrower than first written: exclude a quote that is
  // effectively DEAD, not keep only what trades briskly. Five changes in thirty
  // days -- roughly weekly -- is the line. Dialga, at two changes in a month, is
  // a stale listing rather than a price. Everything above it stays, and the trim
  // and the round-trip guard do the work of keeping a thin card from setting the
  // level: a lone -17.9% day is discarded by the trim whether or not its card
  // passed this screen.
  MIN_REPRICES_30D: 5,
  // The screen is applied as a RATE, not a raw count, so it works at the start
  // of a series too. 15 changes in 30 days is "the price moved on half the days
  // we could see", and that statement survives a window that is only ten days
  // long -- a raw count cannot, which would reject every card on day one and
  // leave the index unable to start at all.
  MIN_OBSERVED_POINTS: 8,
  // How old the newest quote may be before the card is treated as gone dark.
  // COUNTING points is not enough on its own. M Charizard EX (X) 108/106 was
  // picked up at the 1 December reconstitution with five points in its window
  // -- too few to judge a rate on, so the screen waved it through -- and every
  // one of those points was from early November. It then held a seat, voting
  // 0% a day, until the next quarterly reconstitution in March.
  //
  // "Too few points to judge" means two completely different things for a card
  // at the start of a young series and a card that has simply stopped being
  // quoted. Recency is what separates them, and it is the same question the
  // worker's own STALE_HOLDING_DAYS healthcheck already asks about holdings --
  // the index just was not acting on the answer.
  MAX_QUOTE_AGE_DAYS: 14,
  // One product should not supply a bloc of the vote. Three Mews out of fifty
  // cards is a bet on one SKU's supply story, not on modern Pokemon.
  MAX_PER_SET: 3,
  // Membership is recomputed on a schedule, not continuously, so cards hovering
  // at the cut do not thrash in and out week to week.
  RECONSTITUTE_EVERY_DAYS: 91,
  // Russell-style banding around the cut: an incumbent keeps its place while it
  // ranks above BAND_OUT; a challenger must rank above BAND_IN to take one.
  BAND_IN: 40,
  BAND_OUT: 60,
  // A single-day excursion at least this large that returns to within
  // ROUND_TRIP_TOLERANCE_PCT of where it started is held at the prior price.
  // Deliberately low: the signal is the round trip, not the size. The 8 December
  // excursion was only -6.2% and came back to the cent.
  ROUND_TRIP_PCT: 3,
  ROUND_TRIP_TOLERANCE_PCT: 0.5,
};

const day = (d) => new Date(`${d}T00:00:00Z`);
const addDays = (d, n) => new Date(day(d).getTime() + n * 86400000).toISOString().slice(0, 10);
const round2 = (n) => Math.round(n * 100) / 100;
const round4 = (n) => Math.round(n * 10000) / 10000;

/** Sorted {date, price} points, bad entries dropped. */
export function cleanHistory(history) {
  return (history || [])
    .filter((p) => p && typeof p.price === "number" && p.price > 0 && typeof p.date === "string")
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * How many times a card's price actually CHANGED in the window ending `asOf`.
 *
 * Not how many points exist -- a feed republishing the same number daily is not
 * a market.
 */
export function repriceCount(history, asOf, days = 30) {
  return repriceStats(history, asOf, days).changes;
}

/**
 * The same measure, plus the denominator.
 *
 * `rate` is changes per observed step, so the screen can be stated as "the
 * price moved on at least half the days we could see" and hold whatever the
 * window length. That matters at the left edge of a series, where thirty days
 * of history does not exist yet: a raw count would reject every card on the
 * first reconstitution and the index would never start.
 */
export function repriceStats(history, asOf, days = 30) {
  const from = addDays(asOf, -days);
  const pts = cleanHistory(history).filter((p) => p.date > from && p.date <= asOf);
  let changes = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].price !== pts[i - 1].price) changes += 1;
  return { changes, observed: pts.length, rate: pts.length > 1 ? changes / (pts.length - 1) : null };
}

/** Price at or before `asOf` -- carry-forward, so a gap is not a hole. */
export function priceAsOf(history, asOf) {
  const pts = cleanHistory(history);
  let last = null;
  for (const p of pts) {
    if (p.date > asOf) break;
    last = p.price;
  }
  return last;
}

/**
 * Hold a single-day excursion that immediately round-trips.
 *
 * The observed pathology is specific, and worth matching exactly rather than
 * swatting at with a big generic threshold: the price leaves and comes back TO
 * THE CENT.
 *
 *   12-05..12-07  $4,805.91   flat
 *   12-08         $4,509.56   -6.2%
 *   12-09         $4,805.91   back, exactly
 *
 * A real repricing does not return to the cent. A listing that sold, or was
 * briefly undercut, does. So the test is not "was this move big" -- at 6.2% that
 * one slips under any threshold loose enough to be safe -- but "did it come back
 * to where it started". A round trip is noise by construction.
 *
 * CAUSALITY. Confirming a round trip needs the NEXT day's print, which does not
 * exist when today's level is computed. Today's excursion therefore publishes
 * unguarded and is corrected on tomorrow's run, since the series is rebuilt from
 * full history every time. One day of visible blip beats a permanent one, and in
 * practice the trim absorbs a lone card anyway.
 *
 * This is the last line, not the first. The liquidity screen keeps these cards
 * out of the index to begin with, and the trimmed mean discards a soloist that
 * gets in. The guard is for a card that passes both and still round-trips.
 */
export function guardSteps(history, config = INDEX_DEFAULTS) {
  const pts = cleanHistory(history);
  if (pts.length < 3) return pts;
  const out = pts.map((p) => ({ ...p }));
  for (let i = 1; i < out.length - 1; i++) {
    const prev = pts[i - 1].price;
    const here = pts[i].price;
    const next = pts[i + 1].price;
    if (Math.abs((here - prev) / prev) * 100 < config.ROUND_TRIP_PCT) continue;
    if (Math.abs((next - prev) / prev) * 100 <= config.ROUND_TRIP_TOLERANCE_PCT) {
      out[i] = { ...out[i], price: prev, held: true };
    }
  }
  return out;
}

/**
 * Choose the index membership for `asOf`.
 *
 * Screens first (eligible, priced, liquid), then ranks by price, then applies
 * the per-set cap, then bands against the incumbents. `previous` is the member
 * key list from the last reconstitution; pass [] for a cold start.
 */
export function selectConstituents(cards, asOf, previous = [], config = INDEX_DEFAULTS) {
  const prev = new Set(previous);
  const rejected = { illiquid: [], noPrice: [], noData: [], stale: [], ineligible: [], setCap: [] };

  const scored = [];
  for (const c of cards) {
    // `eligible` may be a flag or a predicate on the date, because the
    // ninety-day gate is date-dependent: a set eligible today was not
    // eligible at an earlier reconstitution, and a backfilled series has to
    // respect that or it admits cards months before they existed.
    const eligible = typeof c.eligible === "function" ? c.eligible(asOf) : c.eligible;
    if (eligible === false) { rejected.ineligible.push(c.key); continue; }
    const price = priceAsOf(c.history, asOf);
    if (price === null) { rejected.noPrice.push(c.key); continue; }
    const stats = repriceStats(c.history, asOf);
    // No usable history in the window at all. priceAsOf will happily carry a
    // months-old point forward, so such a card passes the price check and then
    // sails through the liquidity screen as "unjudgeable" -- which is how
    // M Charizard EX (X) 108/106, with zero reprices and a null rate, ended up
    // holding an index seat and voting 0% every single day. One point cannot be
    // a price series; reject rather than admit.
    if (stats.observed < 2) {
      rejected.noData.push({ key: c.key, observed: stats.observed, price });
      continue;
    }
    const newest = cleanHistory(c.history).filter((p) => p.date <= asOf).slice(-1)[0];
    const quoteAge = newest
      ? Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${newest.date}T00:00:00Z`)) / 86400000)
      : Infinity;
    if (quoteAge > config.MAX_QUOTE_AGE_DAYS) {
      rejected.stale.push({ key: c.key, lastPoint: newest ? newest.date : null, ageDays: quoteAge, price });
      continue;
    }
    const required = config.MIN_REPRICES_30D / 30;
    const judgeable = stats.observed >= config.MIN_OBSERVED_POINTS && stats.rate !== null;
    if (judgeable && stats.rate < required) {
      rejected.illiquid.push({ key: c.key, reprices: stats.changes, observed: stats.observed,
                               rate: Math.round(stats.rate * 100) / 100, price });
      continue;
    }
    scored.push({ key: c.key, set_name: c.set_name, price, reprices: stats.changes, rate: stats.rate });
  }
  scored.sort((a, b) => b.price - a.price || (a.key < b.key ? -1 : 1));

  // Rank AFTER the per-set cap, so banding compares like with like.
  const perSet = {};
  const ranked = [];
  for (const s of scored) {
    const n = perSet[s.set_name] || 0;
    if (n >= config.MAX_PER_SET) { rejected.setCap.push(s.key); continue; }
    perSet[s.set_name] = n + 1;
    ranked.push({ ...s, rank: ranked.length + 1 });
  }

  const members = [];
  // Incumbents keep their place while they rank above BAND_OUT.
  for (const r of ranked) {
    if (members.length >= config.CONSTITUENTS) break;
    if (prev.has(r.key) && r.rank <= config.BAND_OUT) members.push(r.key);
  }
  // Challengers fill what is left, but only from above BAND_IN.
  for (const r of ranked) {
    if (members.length >= config.CONSTITUENTS) break;
    if (!prev.has(r.key) && r.rank <= config.BAND_IN) members.push(r.key);
  }
  // Still short (thin cold start, or a mass exit): take the next by rank.
  for (const r of ranked) {
    if (members.length >= config.CONSTITUENTS) break;
    if (!members.includes(r.key)) members.push(r.key);
  }

  return {
    members,
    ranked,
    added: members.filter((k) => !prev.has(k)),
    removed: [...prev].filter((k) => !members.includes(k)),
    rejected,
  };
}

/** Mean after dropping `fraction` from each tail. */
export function trimmedMean(values, fraction = INDEX_DEFAULTS.TRIM_FRACTION) {
  const v = values.filter((x) => Number.isFinite(x)).slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const cut = Math.floor(v.length * fraction);
  const kept = v.length - 2 * cut >= 1 ? v.slice(cut, v.length - cut) : v;
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}

/**
 * Build the chain-linked level series.
 *
 * `membershipFor(date)` returns the member keys in force on that date. Each
 * day's move is the trimmed mean of the returns of cards held on BOTH that day
 * and the one before, so entries and exits contribute nothing on the day they
 * happen -- the whole point.
 */
export function buildIndexSeries(cards, opts = {}, config = INDEX_DEFAULTS) {
  const guarded = new Map(cards.map((c) => [c.key, guardSteps(c.history, config)]));
  const priceOn = (key, date) => {
    const pts = guarded.get(key);
    if (!pts) return null;
    let last = null;
    for (const p of pts) {
      if (p.date > date) break;
      last = p.price;
    }
    return last;
  };

  const dates = opts.dates
    || [...new Set(cards.flatMap((c) => cleanHistory(c.history).map((p) => p.date)))].sort();
  if (!dates.length) return { series: [] };

  const membershipFor = opts.membershipFor || (() => cards.map((c) => c.key));
  const series = [];
  let level = opts.baseLevel ?? 1000;
  let prevDate = null;
  let prevMembers = null;

  for (const date of dates) {
    const members = membershipFor(date);
    if (prevDate === null) {
      series.push({ date, level: round2(level), change: 0, contributing: 0, members: members.length });
      prevDate = date;
      prevMembers = members;
      continue;
    }
    const held = members.filter((k) => prevMembers.includes(k));
    const rets = [];
    for (const k of held) {
      const a = priceOn(k, prevDate);
      const b = priceOn(k, date);
      if (a === null || b === null || a === 0) continue;
      rets.push(((b - a) / a) * 100);
    }
    const move = trimmedMean(rets, config.TRIM_FRACTION);
    if (move !== null) level = level * (1 + move / 100);
    series.push({
      date,
      level: round2(level),
      change: move === null ? 0 : round4(move),
      contributing: rets.length,
      members: members.length,
      entered: members.filter((k) => !prevMembers.includes(k)).length,
      exited: prevMembers.filter((k) => !members.includes(k)).length,
    });
    prevDate = date;
    prevMembers = members;
  }
  return { series };
}

/**
 * Reconstitution calendar: membership is recomputed every
 * RECONSTITUTE_EVERY_DAYS from the first date and held constant in between.
 * Returns a membershipFor(date) closure for buildIndexSeries.
 */
export function reconstitutionSchedule(cards, dates, config = INDEX_DEFAULTS) {
  const points = [];
  // WARM-UP. A liquidity-screened roster cannot be chosen before liquidity can
  // be measured. On the first day of a series every card has one point, nothing
  // is judgeable, and the screen would wave everything through -- including the
  // thin cards it exists to catch, which would then hold their seats until the
  // next quarterly reconstitution. So the first reconstitution waits until
  // there are MIN_OBSERVED_POINTS days to judge on. With a long series this
  // costs about a week at the left edge and buys a roster that means something.
  const warmup = Math.min(Math.max(config.MIN_OBSERVED_POINTS - 1, 0), Math.max(dates.length - 1, 0));
  const startDate = dates[warmup];
  let previous = [];
  let next = startDate;
  for (const d of dates) {
    if (d < next) continue;
    const sel = selectConstituents(cards, d, previous, config);
    points.push({ date: d, members: sel.members, added: sel.added, removed: sel.removed, rejected: sel.rejected });
    previous = sel.members;
    next = addDays(d, config.RECONSTITUTE_EVERY_DAYS);
  }
  const membershipFor = (date) => {
    let m = points[0]?.members || [];
    for (const p of points) {
      if (p.date <= date) m = p.members;
      else break;
    }
    return m;
  };
  return { points, membershipFor, startDate };
}
