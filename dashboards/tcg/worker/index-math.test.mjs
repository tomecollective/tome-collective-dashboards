import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INDEX_DEFAULTS, cleanHistory, repriceCount, priceAsOf, guardSteps,
  selectConstituents, trimmedMean, buildIndexSeries, reconstitutionSchedule,
} from "../../shared/index-math.js";

const card = (key, set_name, pairs, extra = {}) => ({
  key, set_name, history: pairs.map(([date, price]) => ({ date, price })), ...extra,
});
const days = (n) => Array.from({ length: n }, (_, i) =>
  new Date(Date.UTC(2026, 10, 1) + i * 86400000).toISOString().slice(0, 10));
// "liquid" = a price that actually changes; "thin" = the same number republished.
const liquid = (key, set_name, base = 100, n = 31) =>
  card(key, set_name, days(n).map((d, i) => [d, base + i]));
const thin = (key, set_name, base = 4800, n = 31) =>
  card(key, set_name, days(n).map((d) => [d, base]));
const pts = (pairs) => pairs.map(([date, price]) => ({ date, price }));

test("cleanHistory drops zero, negative and malformed points", () => {
  const h = [{ date: "2026-11-02", price: 10 }, { date: "2026-11-01", price: 0 },
             { date: "2026-11-03", price: -5 }, { date: "2026-11-04" }, null];
  assert.deepEqual(cleanHistory(h), [{ date: "2026-11-02", price: 10 }]);
});

test("repriceCount counts CHANGES, not points", () => {
  assert.equal(repriceCount(pts([["2026-11-01", 100], ["2026-11-02", 100], ["2026-11-03", 100],
                                 ["2026-11-04", 100], ["2026-11-05", 100], ["2026-11-06", 110]]),
                            "2026-11-06"), 1);
});

test("priceAsOf carries the last price forward across a gap", () => {
  const h = pts([["2026-11-01", 10], ["2026-11-05", 12]]);
  assert.equal(priceAsOf(h, "2026-11-03"), 10);
  assert.equal(priceAsOf(h, "2026-11-09"), 12);
  assert.equal(priceAsOf(h, "2026-10-31"), null);
});

test("guardSteps holds a round trip and keeps a real repricing", () => {
  // The Latias shape: flat, one excursion, back to the identical number.
  const latias = pts([["2026-12-05", 4805.91], ["2026-12-06", 4805.91], ["2026-12-07", 4805.91],
                      ["2026-12-08", 4509.56], ["2026-12-09", 4805.91]]);
  const held = guardSteps(latias);
  assert.equal(held[3].price, 4805.91, "the 8 Dec round trip is held at the prior price");
  assert.equal(held[3].held, true);

  // A step that does not come back is a real repricing.
  const real = pts([["2026-12-05", 100], ["2026-12-06", 100], ["2026-12-07", 80], ["2026-12-08", 78]]);
  const kept = guardSteps(real);
  assert.equal(kept[2].price, 80);
  assert.ok(!kept[2].held);

  // A large move that STAYS is kept too -- only the return trip is suspect.
  const stepped = pts([["2026-12-05", 100], ["2026-12-06", 70], ["2026-12-07", 70], ["2026-12-08", 69]]);
  assert.equal(guardSteps(stepped)[1].price, 70, "a -30% step that holds is kept");
});

test("trimmedMean discards a single soloist", () => {
  const vals = [0, 0, 0, 0, 0, 0, 0, 0, 0, 50];
  assert.equal(vals.reduce((a, b) => a + b, 0) / vals.length, 5, "the plain mean is misled");
  assert.equal(trimmedMean(vals, 0.10), 0, "the trimmed mean is not");
});

test("the liquidity screen excludes a thin card however expensive it is", () => {
  const cards = [thin("latias", "Team Up", 4805), liquid("a", "Evolving Skies", 100),
                 liquid("b", "Fusion Strike", 90)];
  const sel = selectConstituents(cards, "2026-12-01", [], { ...INDEX_DEFAULTS, CONSTITUENTS: 3 });
  assert.ok(!sel.members.includes("latias"), "the most expensive card is screened out on liquidity");
  assert.equal(sel.rejected.illiquid[0].key, "latias");
  assert.deepEqual(sel.members, ["a", "b"]);
});

test("the per-set cap stops one product supplying a bloc", () => {
  const cards = [
    liquid("mew-b", "30th Celebration", 4384), liquid("mew-r", "30th Celebration", 4034),
    liquid("mew-g", "30th Celebration", 3125), liquid("mew-4", "30th Celebration", 3000),
    liquid("other", "Evolving Skies", 50),
  ];
  const sel = selectConstituents(cards, "2026-12-01", [],
    { ...INDEX_DEFAULTS, CONSTITUENTS: 5, MAX_PER_SET: 3 });
  assert.equal(sel.members.filter((k) => k.startsWith("mew")).length, 3);
  assert.ok(sel.rejected.setCap.includes("mew-4"));
});

test("banding keeps an incumbent that slipped past the entry rank", () => {
  const cards = [];
  for (let i = 0; i < 60; i++) cards.push(liquid(`c${String(i).padStart(2, "0")}`, `set${i}`, 1000 - i * 10));
  const incumbent = "c49"; // rank 50: inside BAND_OUT, outside BAND_IN
  const sel = selectConstituents(cards, "2026-12-01", [incumbent],
    { ...INDEX_DEFAULTS, CONSTITUENTS: 45, BAND_IN: 40, BAND_OUT: 60 });
  assert.ok(sel.members.includes(incumbent), "incumbent above BAND_OUT is retained");
});

test("a card ENTERING the index contributes nothing on its first day", () => {
  // The 15 December scenario: three Mews worth $11,544 join a steady index.
  // Under the old price sum that is a +31% day. Here it must be zero.
  const steady = (k, s, p) => card(k, s, [["2026-12-01", p], ["2026-12-02", p], ["2026-12-03", p]]);
  const cards = [
    steady("a", "Evolving Skies", 100), steady("b", "Fusion Strike", 100),
    steady("mew-b", "30th Celebration", 4384.64),
    steady("mew-r", "30th Celebration", 4034.56),
    steady("mew-g", "30th Celebration", 3125.18),
  ];
  const before = ["a", "b"];
  const after = ["a", "b", "mew-b", "mew-r", "mew-g"];
  const { series } = buildIndexSeries(cards, {
    dates: ["2026-12-01", "2026-12-02", "2026-12-03"],
    membershipFor: (d) => (d < "2026-12-03" ? before : after),
    baseLevel: 1000,
  });
  const entryDay = series[2];
  assert.equal(entryDay.entered, 3);
  assert.equal(entryDay.change, 0, "entry day move is zero, not +31%");
  assert.equal(entryDay.level, 1000);
  assert.equal(entryDay.contributing, 2, "only cards held on both days voted");
});

test("one thin card cannot swing the level the way the price sum did", () => {
  // 20 cards flat, plus the 19 November Latias drop of -17.9%.
  const flat = [];
  for (let i = 0; i < 20; i++) flat.push(card(`c${i}`, `set${i}`, [["2026-11-18", 100], ["2026-11-19", 100]]));
  const cards = [...flat, card("latias", "Team Up", [["2026-11-18", 4699.75], ["2026-11-19", 3857.80]])];
  const keys = cards.map((c) => c.key);
  const { series } = buildIndexSeries(cards, {
    dates: ["2026-11-18", "2026-11-19"], membershipFor: () => keys, baseLevel: 1000,
  });
  assert.equal(series[1].change, 0, "price sum said -2.25%; the trim says nothing happened");
});

test("a broad move is NOT trimmed away", () => {
  // The trim must discard soloists without going deaf to real breadth.
  const cards = [];
  for (let i = 0; i < 20; i++) cards.push(card(`c${i}`, `set${i}`, [["2026-11-18", 100], ["2026-11-19", 97]]));
  const keys = cards.map((c) => c.key);
  const { series } = buildIndexSeries(cards, {
    dates: ["2026-11-18", "2026-11-19"], membershipFor: () => keys, baseLevel: 1000,
  });
  assert.equal(series[1].change, -3, "every card down 3% reads as -3%");
});

test("reconstitution holds membership between scheduled dates", () => {
  const cards = [];
  for (let i = 0; i < 10; i++) cards.push(liquid(`c${i}`, `set${i}`, 100 - i));
  const dates = days(31);
  const { points, membershipFor } = reconstitutionSchedule(cards, dates,
    { ...INDEX_DEFAULTS, CONSTITUENTS: 5, RECONSTITUTE_EVERY_DAYS: 91 });
  assert.equal(points.length, 1, "one reconstitution inside a 31-day window");
  assert.deepEqual(membershipFor(dates[5]), membershipFor(dates[30]));
});

test("the level is unchanged when every constituent is unchanged", () => {
  const cards = [card("a", "s", [["2026-12-01", 10], ["2026-12-02", 10]]),
                 card("b", "s2", [["2026-12-01", 20], ["2026-12-02", 20]])];
  const { series } = buildIndexSeries(cards, {
    dates: ["2026-12-01", "2026-12-02"], membershipFor: () => ["a", "b"], baseLevel: 36731.95,
  });
  assert.equal(series[1].level, 36731.95);
});

test("eligibility may be a predicate on the date", () => {
  // The ninety-day gate is date-dependent. A card whose set was not yet
  // eligible at an earlier reconstitution must not be admitted retroactively.
  const gated = {
    ...liquid("new-set", "30th Celebration", 500),
    eligible: (asOf) => asOf >= "2026-11-20",
  };
  const other = liquid("old", "Evolving Skies", 100);
  const cfg = { ...INDEX_DEFAULTS, CONSTITUENTS: 5 };
  assert.ok(!selectConstituents([gated, other], "2026-11-15", [], cfg).members.includes("new-set"));
  assert.ok(selectConstituents([gated, other], "2026-11-25", [], cfg).members.includes("new-set"));
});

test("a card with no price series cannot hold a seat", () => {
  // One ancient point, nothing since. priceAsOf carries it forward, so without
  // an explicit check it passes the price test and the liquidity screen waves
  // it through as unjudgeable.
  const ghost = { key: "ghost", set_name: "Old", history: [{ date: "2026-01-01", price: 1501.23 }] };
  const real = liquid("real", "Evolving Skies", 100);
  const sel = selectConstituents([ghost, real], "2026-12-01", [], { ...INDEX_DEFAULTS, CONSTITUENTS: 5 });
  assert.ok(!sel.members.includes("ghost"), "the dead card is refused");
  assert.equal(sel.rejected.noData[0].key, "ghost");
  assert.ok(sel.members.includes("real"));
});

test("a card whose quote has gone dark loses its seat", () => {
  // The M Charizard case: enough points to clear the empty-history check, too
  // few to judge a rate on, and all of them weeks old. Counting alone admits
  // it; recency is what catches it.
  const darkened = {
    key: "darkened", set_name: "Flashfire",
    history: [["2026-10-29", 1501.23], ["2026-10-31", 1498.0], ["2026-11-02", 1501.23],
              ["2026-11-04", 1499.5], ["2026-11-05", 1501.23]].map(([date, price]) => ({ date, price })),
  };
  const live = liquid("live", "Evolving Skies", 100);
  const sel = selectConstituents([darkened, live], "2026-12-01", [], { ...INDEX_DEFAULTS, CONSTITUENTS: 5 });
  assert.ok(!sel.members.includes("darkened"), "a quote weeks stale cannot hold a seat");
  assert.equal(sel.rejected.stale[0].lastPoint, "2026-11-05");
  assert.equal(sel.rejected.stale[0].ageDays, 26);

  // Judged a day after its last print, the same card is perfectly fine.
  const fresh = selectConstituents([darkened, live], "2026-11-06", [], { ...INDEX_DEFAULTS, CONSTITUENTS: 5 });
  assert.ok(fresh.members.includes("darkened"), "recent quotes are not penalised for being few");
});
