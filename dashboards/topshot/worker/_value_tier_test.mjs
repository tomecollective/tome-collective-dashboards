// Offline check of the value-upgrade rule. Run: node _value_tier_test.mjs
import { valueTier, effectiveTier, VALUE_TIER_MIN_PRICE, __collectionTestables__ as T } from "./collection.js";
let fails = 0;
const eq = (name, got, want) => { if (got !== want) { fails++; console.error("FAIL", name, "got", got, "want", want); } else console.log("ok  ", name); };

// Calibration points from the Nov 17 2026 wallet check (game discount in comments).
eq("Fandom $15 -> Rare (game 10%)", effectiveTier("Fandom", 15), "Rare");
eq("Fandom $5.50 -> Rare (game 10%)", effectiveTier("Fandom", 5.5), "Rare");
eq("Fandom $6.75 -> Rare (game 10%)", effectiveTier("Fandom", 6.75), "Rare");
eq("Common $2.82 stays Common (Gilmore, game 5%)", effectiveTier("Common", 2.82), "Common");
eq("Fandom $4.33 -> Rare (Robinson-level, game 10%)", effectiveTier("Fandom", 4.33), "Rare");
eq("Fandom $4.98 -> Rare (Thompson, game 10%)", effectiveTier("Fandom", 4.98), "Rare");
eq("Common $3.49 just under cutoff", effectiveTier("Common", 3.49), "Common");
eq("Cheap Fresh Threads (Rare by name) is 5% (Ibaka, game 5%)", effectiveTier("Fandom", 0.23), "Fandom");
eq("Common $0.20 stays Common (game 5%)", effectiveTier("Common", 0.2), "Common");
eq("Fandom no price stays Fandom", effectiveTier("Fandom", null), "Fandom");
// Value never lowers a tier.
eq("Legendary $0.10 stays Legendary", effectiveTier("Legendary", 0.1), "Legendary");
eq("Ultimate $1 stays Ultimate", effectiveTier("Ultimate", 1), "Ultimate");
eq("Rare $1000 stays Rare until Legendary cutoff is known", effectiveTier("Rare", 1000), "Rare");
eq("Unknown set tier + $20 -> Rare", effectiveTier("Unknown", 20), "Rare");

// If Legendary/Ultimate cutoffs are set later, higher cutoffs win first.
VALUE_TIER_MIN_PRICE.Legendary = 100; VALUE_TIER_MIN_PRICE.Ultimate = 500;
eq("with cutoffs: Rare $150 -> Legendary", effectiveTier("Rare", 150), "Legendary");
eq("with cutoffs: Rare $600 -> Ultimate", effectiveTier("Rare", 600), "Ultimate");
eq("with cutoffs: Legendary $20 stays Legendary", effectiveTier("Legendary", 20), "Legendary");
VALUE_TIER_MIN_PRICE.Legendary = null; VALUE_TIER_MIN_PRICE.Ultimate = null;

// End to end through buildCollection: best Moment per player uses the effective tier.
const body = T.buildCollection({
  address: "0xabc", username: null, total: 3,
  moments: [
    { id: "1", setID: 49, playID: 10, serial: 142 },  // Vintage Vibes (Fandom, verified), $15 -> Rare
    { id: "2", setID: 48, playID: 10, serial: 9000 }, // Archive Set (Common, verified), $0.30
    { id: "3", setID: 48, playID: 11, serial: 455 },  // Archive Set, $2.82
  ],
  // Inventory tiers here are deliberately wrong: the verified list wins.
  inventory: { 49: { name: "Vintage Vibes", tier: "Rare" }, 48: { name: "Archive Set", tier: "Fandom" } },
  snapshot: { editions: [
    { setID: 49, playID: 10, playerName: "Allen Iverson", avgSalePrice: 15, lowAsk: 15 },
    { setID: 48, playID: 10, playerName: "Allen Iverson", lowAsk: 0.3 },
    { setID: 48, playID: 11, playerName: "Artis Gilmore", avgSalePrice: 2.82, lowAsk: 4.99 },
  ] },
  playsIndex: {},
});
const ai = body.players.find((p) => p.name === "Allen Iverson");
const ag = body.players.find((p) => p.name === "Artis Gilmore");
eq("Iverson best tier", ai.best.tier, "Rare");
eq("Iverson best came from value", ai.moments[0].tierSource, "value");
eq("Gilmore best tier", ag.best.tier, "Common");
// Fresh Threads: the cheap /11111 set (id 55) is Common on the marketplace, so Ibaka
// stays at 5% (game 5%); a later Fresh Threads (id 93, /425) is Rare.
const ft = T.buildCollection({ address: "0xabc", username: null, total: 1,
  moments: [{ id: "9", setID: 55, playID: 20, serial: 9047 }],
  inventory: { 55: { name: "Fresh Threads", tier: "Rare" } },
  snapshot: { editions: [{ setID: 55, playID: 20, playerName: "Serge Ibaka", avgSalePrice: 0.23, lowAsk: 0.47 }] }, playsIndex: {} });
eq("Ibaka cheap Fresh Threads best tier", ft.players[0].best.tier, "Common");
const ft2 = T.buildCollection({ address: "0xabc", username: null, total: 1,
  moments: [{ id: "9", setID: 55, playID: 21, serial: 12 }],
  inventory: { 55: { name: "Fresh Threads", tier: "Common" } },
  snapshot: { editions: [{ setID: 55, playID: 21, playerName: "Some Star", avgSalePrice: 13.69, lowAsk: 15 }] }, playsIndex: {} });
eq("Valuable Fresh Threads lifted by value", ft2.players[0].best.tier, "Rare");
const ft3 = T.buildCollection({ address: "0xabc", username: null, total: 1,
  moments: [{ id: "9", setID: 93, playID: 22, serial: 300 }],
  inventory: { 93: { name: "Fresh Threads", tier: "Fandom" } },
  snapshot: { editions: [{ setID: 93, playID: 22, playerName: "Other", avgSalePrice: 1, lowAsk: 1 }] }, playsIndex: {} });
eq("Fresh Threads id 93 is Rare", ft3.players[0].best.tier, "Rare");
// Mixed set: The Anthology: LeBron James (id 100) is Legendary for small editions.
const an = T.buildCollection({ address: "0xabc", username: null, total: 2,
  moments: [{ id: "a", setID: 100, playID: 30, serial: 5 }, { id: "b", setID: 100, playID: 31, serial: 5 }],
  inventory: { 100: { name: "The Anthology: LeBron James", tier: "Legendary", circulationByPlay: { 30: 45, 31: 497 } } },
  snapshot: { editions: [{ setID: 100, playID: 30, playerName: "LeBron James", lowAsk: 0.5 }, { setID: 100, playID: 31, playerName: "LeBron James 2", lowAsk: 0.5 }] }, playsIndex: {} });
eq("Anthology /45 is Legendary", an.players.find((p) => p.name === "LeBron James").best.tier, "Legendary");
eq("Anthology /497 is Rare", an.players.find((p) => p.name === "LeBron James 2").best.tier, "Rare");
// A set not on the verified list has no set tier (no guess).
const un = T.buildCollection({ address: "0xabc", username: null, total: 1,
  moments: [{ id: "u", setID: 1, playID: 40, serial: 1 }],
  inventory: { 1: { name: "Genesis", tier: "Founders" } },
  snapshot: { editions: [{ setID: 1, playID: 40, playerName: "Old", lowAsk: 1 }] }, playsIndex: {} });
eq("Unverified set has no set tier", un.players[0].moments[0].setTier, "Unknown");
if (fails) { console.error(fails + " failure(s)"); process.exit(1); }
console.log("ALL VALUE-TIER TESTS PASSED");
