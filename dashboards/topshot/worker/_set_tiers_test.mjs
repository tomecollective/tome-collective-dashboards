// Offline check of the verified set-tier list and the low-ask readers that use it.
// Run: node dashboards/topshot/worker/_set_tiers_test.mjs
import assert from "node:assert/strict";
import { SET_TIERS, MIXED_SET_RULES, verifiedTier, verifiedSetLabel } from "./set-tiers.js";
import { momentLowAsks, commonFandomLowAsks } from "./worker.js";

const OK = new Set(["Common", "Fandom", "Rare", "Legendary", "Ultimate"]);
for (const [id, t] of Object.entries(SET_TIERS)) assert.ok(OK.has(t), `set ${id}: ${t}`);
for (const id of Object.keys(MIXED_SET_RULES)) assert.equal(SET_TIERS[id], undefined, `set ${id} both fixed and mixed`);

// Spot checks against what the marketplace showed (Dec 14 2026).
assert.equal(verifiedTier(25), "Rare");        // Run It Back (guess said Fandom)
assert.equal(verifiedTier(160), "Legendary");  // Run It Back: Legacies
assert.equal(verifiedTier(49), "Fandom");      // Vintage Vibes 2005-06
assert.equal(verifiedTier(225), "Common");     // Vintage Vibes, newer drop
assert.equal(verifiedTier(7), "Rare");         // Rookie Debut, Series 1 /250
assert.equal(verifiedTier(91), "Common");      // Rookie Debut, Series 4 /4000
assert.equal(verifiedTier(55), "Common");      // Fresh Threads /11111
assert.equal(verifiedTier(93), "Rare");        // Fresh Threads /425
assert.equal(verifiedTier(1), null);           // Genesis: not on the marketplace
assert.equal(verifiedTier(156), null);         // empty set
assert.equal(verifiedTier(9999), null);        // unknown / WNBA
// Mixed sets by edition size.
assert.equal(verifiedTier(174, 60), "Legendary");
assert.equal(verifiedTier(174, 376), "Rare");
assert.equal(verifiedTier(174, 1432), "Common");
assert.equal(verifiedTier(141, 209), "Rare");
assert.equal(verifiedTier(141, 250), "Fandom");
assert.equal(verifiedTier(114, 98), "Legendary");
assert.equal(verifiedTier(114, 187), "Rare");
assert.equal(verifiedTier(114, null), null);
assert.equal(verifiedSetLabel(174), "Mixed");
assert.equal(verifiedSetLabel(2), "Common");
assert.equal(verifiedSetLabel(1), null);

// Low asks use the verified tier, ignore the stored (guessed) one, and leave out
// editions with no verified tier.
const snapshot = { editions: [
  { setID: 25, playID: 1, playerName: "Walt Frazier", league: "NBA", tier: "Fandom", lowAsk: 120, circulation: 275 },
  { setID: 1, playID: 2, playerName: "Walt Frazier", league: "NBA", tier: "Founders", lowAsk: 5, circulation: 1 },
  { setID: 48, playID: 3, playerName: "Nikola Mirotic", league: "NBA", tier: "Common", lowAsk: 1.4, circulation: 20000 },
  { setID: 174, playID: 4, playerName: "Nikola Mirotic", league: "NBA", tier: "Rare", lowAsk: 1.2, circulation: 1300 },
] };
const m = momentLowAsks(snapshot);
assert.deepEqual(m["walt frazier"] && { ask: m["walt frazier"].lowAsk, tier: m["walt frazier"].tier, by: m["walt frazier"].byTier }, { ask: 120, tier: "R", by: { R: 120 } });
assert.equal(m["nikola mirotic"].tier, "C/F");
assert.equal(m["nikola mirotic"].lowAsk, 1.2);
assert.deepEqual(m["nikola mirotic"].byTier, { "C/F": 1.2 });
const cf = commonFandomLowAsks(snapshot);
assert.equal(cf["walt frazier"], undefined);
assert.equal(cf["nikola mirotic"].lowAsk, 1.2);
console.log("set tiers: all checks passed");
