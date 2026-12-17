// Compares Atlas listed editions with our editions:snapshot. Pure function, no I/O.
const TIER_CODE = { COMMON: "C/F", FANDOM: "C/F", RARE: "R", LEGENDARY: "L", ULTIMATE: "U" };
const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim();
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

export function compare(atlasEds, snap, { players = [], ourLowAsks = null } = {}) {
  const ours = new Map((snap?.editions || []).map((e) => [`${e.setID}_${e.playID}`, e]));
  const std = atlasEds.filter((e) => e.parallel === "Standard");
  const res = {
    atlasListed: atlasEds.length,
    atlasStandard: std.length,
    atlasOtherParallels: atlasEds.length - std.length,
    oursEditions: ours.size,
    oursWithLowAsk: [...ours.values()].filter((e) => e.lowAsk != null).length,
  };
  // Standard editions match ours on setID + playID (editionTemplateId equals the Flow playID on older sets).
  let matched = 0, bothPriced = 0, exact = 0, within5 = 0, oursHigher = 0, oursLower = 0, filled = 0, notInOurs = 0;
  const ratios = [], diffs = [];
  const atlasKeys = new Set();
  for (const a of std) {
    const k = `${a.setId}_${a.playId}`;
    atlasKeys.add(k);
    const o = ours.get(k);
    if (!o) { notInOurs++; continue; }
    matched++;
    if (a.lowAsk == null) continue;
    if (o.lowAsk == null) { filled++; continue; }
    bothPriced++;
    const d = o.lowAsk - a.lowAsk;
    if (Math.abs(d) < 0.005) exact++;
    if (Math.abs(d) <= 0.05 * a.lowAsk) within5++;
    if (d > 0.005) oursHigher++; else if (d < -0.005) oursLower++;
    ratios.push(o.lowAsk / a.lowAsk);
    diffs.push({ player: a.player, set: a.set, ours: o.lowAsk, atlas: a.lowAsk });
  }
  // Non-Standard parallels: do they also line up with our setID + playID keys?
  const otherMatch = atlasEds.filter((e) => e.parallel !== "Standard" && ours.has(`${e.setId}_${e.playId}`)).length;
  // Editions where we show a price but Atlas lists no copy (likely stale on our side).
  const staleOurs = [...ours.entries()].filter(([k, e]) => e.lowAsk != null && !atlasKeys.has(k));
  Object.assign(res, {
    standardMatchedOurKey: matched, standardNotInOurSnapshot: notInOurs, otherParallelsMatchingOurKey: otherMatch,
    bothPriced, exactSame: exact, within5pct: within5, oursHigher, oursLower,
    medianOursOverAtlas: median(ratios) == null ? null : Number(median(ratios).toFixed(3)),
    atlasFillsOurNoPrice: filled,
    oursPricedButAtlasNoListing: staleOurs.length,
    staleExamples: staleOurs.slice(0, 5).map(([, e]) => ({ player: e.playerName, set: e.setName, ours: e.lowAsk })),
    biggestGaps: diffs.sort((x, y) => Math.abs(y.ours - y.atlas) / y.atlas - Math.abs(x.ours - x.atlas) / x.atlas).slice(0, 8),
  });
  // Players with any price.
  const atlasPlayers = new Set(atlasEds.filter((e) => e.lowAsk != null && e.player).map((e) => norm(e.player)));
  const ourPlayers = new Set([...ours.values()].filter((e) => e.lowAsk != null && e.playerName).map((e) => norm(e.playerName)));
  res.playersWithPrice = { atlas: atlasPlayers.size, ours: ourPlayers.size, atlasOnly: [...atlasPlayers].filter((p) => !ourPlayers.has(p)).length };
  // Spot checks: cheapest listing per player, by tier.
  res.spot = players.map((name) => {
    const n = norm(name);
    const mine = atlasEds.filter((e) => norm(e.player) === n && e.lowAsk != null);
    const byTier = {};
    let best = null;
    for (const e of mine) {
      const c = TIER_CODE[e.tier] || e.tier;
      if (byTier[c] == null || e.lowAsk < byTier[c]) byTier[c] = e.lowAsk;
      if (!best || e.lowAsk < best.lowAsk) best = e;
    }
    const o = ourLowAsks ? Object.values(ourLowAsks).find((p) => norm(p.name) === n) : null;
    return {
      name,
      atlas: best ? { lowAsk: best.lowAsk, tier: TIER_CODE[best.tier] || best.tier, set: best.set, parallel: best.parallel, byTier } : null,
      ours: o ? { lowAsk: o.lowAsk, tier: o.tier, set: o.setName, byTier: o.byTier } : null,
    };
  });
  return res;
}
