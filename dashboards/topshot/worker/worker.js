// tome-topshot worker — patched 2026-09-24
// Change from the live version: the scheduled run no longer rebuilds the whole
// editions snapshot (which read every edition key on every run, ~7M KV reads/day).
// It now patches only the editions it touched into the stored snapshot.
// Full rebuilds remain on /admin/rebuild-snapshot and /admin/sweep-sets.
// 2026-12-17: + Top Shot Atlas price crawl (atlas.js, cron 4-54/10); low-ask routes use it while fresh
//             + POST /admin/atlas-run
// 2026-10-20: + GET /api/topshot/eligible (Pro-night set eligibility, internal)
//             + POST /admin/sweep-sets-range (incremental set sweep)

import { normalizeName } from "../../shared/names.js";
import { handleCollection, queryTopShotProfile } from "./collection.js";
import { verifiedTier, verifiedSetLabel } from "./set-tiers.js";
import { runAtlasSlice, freshAtlas, atlasRows, ATLAS_PRICES_KEY, ATLAS_CRAWL_KEY } from "./atlas.js";

var FLOW_REST = "https://rest-mainnet.onflow.org/v1";
var TOPSHOT_ADDR = "0x0b2a3299cc857e29";
var STOREFRONT_TYPE = "A.4eb8a10cb9f87357.NFTStorefrontV2";
var NFT_TYPE_MATCH = "TopShot";
var MAX_BLOCK_RANGE = 250;
var MAX_EVENTS_PER_RUN = 400;
// Up to 4 x 250 blocks per run, so the index catches up when it falls behind
// instead of drifting further back every 5 minutes.
var MAX_CHUNKS_PER_RUN = 4;
var SALES_HISTORY_CAP = 20;
var FREE_TEASER_LIMIT = 10;
var EDITIONS_SNAPSHOT_KEY = "editions:snapshot";
var SNAPSHOT_READ_CONCURRENCY = 25;
var NAME_PATTERN_TIERS = [
  { pattern: /^(WNBA )?Base Set$/i, tier: "Common", source: `Top Shot blog: "The 'Base Set' is the standard Common Set every season"` },
  { pattern: /^(WNBA )?Metallic Gold LE\b/i, tier: "Rare", source: `Top Shot blog: "'Metallic Gold LE' is the standard Rare Set every season"` },
  { pattern: /^Throwdowns\d*$/i, tier: "Rare", source: 'Top Shot blog: grouped under "Rare Sets" alongside Metallic Gold LE' },
  { pattern: /^For [Tt]he Win$/i, tier: "Rare", source: 'Top Shot blog: grouped under "Rare Sets" alongside Metallic Gold LE' },
  { pattern: /^Denied!?$/i, tier: "Rare", source: 'Top Shot blog: grouped under "Rare Sets" alongside Metallic Gold LE' },
  { pattern: /^(WNBA )?Video Game Numbers$/i, tier: "Rare", source: 'Top Shot blog: grouped under "Rare Sets" alongside Metallic Gold LE' },
  { pattern: /^Fresh Threads$/i, tier: "Rare", source: 'Top Shot blog: grouped under "Rare Sets" alongside Metallic Gold LE' }
];
function classifyByNamePattern(name) {
  for (const { pattern, tier } of NAME_PATTERN_TIERS) {
    if (pattern.test(name)) return tier;
  }
  return null;
}
var ROOKIE_DEBUT_PATTERN = /^(WNBA )?Rookie (Debut|Revelation)$/i;
function isRookieDebutSet(setName) {
  return ROOKIE_DEBUT_PATTERN.test(setName || "");
}
var TIER_OVERRIDES = {
  1: "Founders",
  2: "Common",
  3: "Ultimate",
  4: "Legendary"
};
// Set tier for the inventory: the verified list first ("Mixed" for sets whose tier
// depends on edition size), else the old guess (name pattern / overrides / modal
// mint count), which is kept only for display of sets not on the list (WNBA, new
// releases). Prices and discounts never use a guessed tier.
function inventoryTier(setID, name, stats) {
  return verifiedSetLabel(setID) || TIER_OVERRIDES[setID] || classifyByNamePattern(name) || (stats ? classifyTier(Object.values(stats.circulationByPlay)) : "Unknown");
}
// Tier of one edition: verified (per edition size for mixed sets), else the
// inventory's set tier.
function editionTier(e, inventory) {
  const circ = e.circulation ?? inventory[e.setID]?.circulationByPlay?.[String(e.playID)] ?? null;
  return verifiedTier(e.setID, circ) || inventory[e.setID]?.tier || "Unknown";
}
function classifyTier(counts) {
  if (!counts || counts.length === 0) return "Unknown";
  const freq = new Map();
  for (const c of counts) freq.set(c, (freq.get(c) || 0) + 1);
  let typical = counts[0];
  let bestCount = -1;
  for (const [c, n] of freq) {
    if (n > bestCount || n === bestCount && c > typical) {
      typical = c;
      bestCount = n;
    }
  }
  if (typical <= 3) return "Ultimate";
  if (typical <= 125) return "Legendary";
  if (typical >= 500 && typical <= 2022) return "Rare";
  if (typical >= 4e3) return "Common";
  return "Fandom";
}
function base64ToUtf8(b64) {
  const binaryStr = atob(b64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) bytes[i] = binaryStr.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}
async function flowScript(script, args) {
  const body = JSON.stringify({
    script: btoa(script),
    arguments: args.map((a) => btoa(JSON.stringify(a)))
  });
  const res = await fetch(`${FLOW_REST}/scripts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Flow script non-JSON response: ${text.slice(0, 300)}`);
  }
  if (typeof parsed !== "string") {
    throw new Error(`Flow script error: ${JSON.stringify(parsed).slice(0, 300)}`);
  }
  return JSON.parse(base64ToUtf8(parsed));
}
async function latestSealed() {
  const res = await fetch(`${FLOW_REST}/blocks?height=sealed`);
  const blocks = await res.json();
  return { height: parseInt(blocks[0].header.height, 10), timestamp: blocks[0].header.timestamp || null };
}
async function getEvents(eventType, startHeight, endHeight) {
  const res = await fetch(
    `${FLOW_REST}/events?type=${eventType}&start_height=${startHeight}&end_height=${endHeight}`
  );
  const blocks = await res.json();
  if (blocks.code) throw new Error(`Flow events error: ${JSON.stringify(blocks)}`);
  const events = [];
  for (const block of blocks) {
    for (const ev of block.events || []) {
      const payload = JSON.parse(atob(ev.payload));
      const fields = {};
      for (const f of payload.value.fields) fields[f.name] = f.value;
      events.push({
        blockHeight: parseInt(block.block_height, 10),
        blockTimestamp: block.block_timestamp,
        txIndex: parseInt(ev.transaction_index ?? 0, 10) || 0,
        eventIndex: parseInt(ev.event_index ?? 0, 10) || 0,
        fields
      });
    }
  }
  return events;
}
function fieldStr(fields, name) {
  const f = fields[name];
  if (!f) return null;
  return f.value != null ? f.value.toString() : null;
}
function isTopShotEvent(fields) {
  const t = fields.nftType?.value?.staticType?.typeID || "";
  return t.includes(NFT_TYPE_MATCH);
}
async function resolveMomentIdentity(ownerAddress, nftID) {
  const script = `
import TopShot from ${TOPSHOT_ADDR}
import MetadataViews from 0x1d7e57aa55817448
import ViewResolver from 0x1d7e57aa55817448

access(all) fun main(account: Address, id: UInt64): {String: String}? {
    let acct = getAccount(account)
    let collectionRef = acct.capabilities.borrow<&{TopShot.MomentCollectionPublic}>(/public/MomentCollection)
    if collectionRef == nil { return nil }
    let token = collectionRef!.borrowMoment(id: id)
    if token == nil { return nil }
    let result: {String: String} = {
        "setID": token!.data.setID.toString(),
        "playID": token!.data.playID.toString(),
        "serialNumber": token!.data.serialNumber.toString()
    }
    let nft = token! as &{ViewResolver.Resolver}
    let displayView = nft.resolveView(Type<MetadataViews.Display>())
    if displayView != nil {
        let d = displayView! as! MetadataViews.Display
        result["imageURL"] = d.thumbnail.uri()
    }
    return result
}`;
  const result = await flowScript(script, [
    { type: "Address", value: ownerAddress },
    { type: "UInt64", value: String(nftID) }
  ]);
  if (!result.value) return null;
  const dictEntries = result.value.value;
  const out = {};
  for (const entry of dictEntries) out[entry.key.value] = entry.value.value;
  return {
    setID: parseInt(out.setID, 10),
    playID: parseInt(out.playID, 10),
    serialNumber: parseInt(out.serialNumber, 10),
    imageURL: out.imageURL || null
  };
}
async function getSetName(setID) {
  const script = `
import TopShot from ${TOPSHOT_ADDR}
access(all) fun main(setID: UInt32): String? {
    return TopShot.getSetName(setID: setID)
}`;
  const result = await flowScript(script, [{ type: "UInt32", value: String(setID) }]);
  return result.value ? result.value.value : null;
}
async function getSetCirculationStats(setID) {
  const script = `
import TopShot from ${TOPSHOT_ADDR}
access(all) fun main(setID: UInt32): TopShot.QuerySetData? {
    return TopShot.getSetData(setID: setID)
}`;
  const result = await flowScript(script, [{ type: "UInt32", value: String(setID) }]);
  if (!result.value) return null;
  const structValue = result.value.value;
  const fields = {};
  for (const f of structValue.fields) fields[f.name] = f.value;
  const nmpp = fields.numberMintedPerPlay?.value || [];
  const circulationByPlay = {};
  for (const entry of nmpp) circulationByPlay[entry.key.value] = parseInt(entry.value.value, 10);
  const counts = Object.values(circulationByPlay);
  if (counts.length === 0) return null;
  return {
    minCirc: Math.min(...counts),
    maxCirc: Math.max(...counts),
    playCount: counts.length,
    circulationByPlay
  };
}
var WNBA_TEAMS = new Set([
  "Aces", "Dream", "Fever", "Liberty", "Lynx", "Mercury", "Mystics",
  "Sky", "Sparks", "Storm", "Sun", "Valkyries", "Wings"
]);
function deriveLeague(setName, teamName) {
  if (setName && /^WNBA\b/i.test(setName.trim())) return "WNBA";
  if (!teamName) return null;
  const lastWord = teamName.trim().split(/\s+/).pop();
  return WNBA_TEAMS.has(lastWord) ? "WNBA" : "NBA";
}
async function getPlayIdentity(playID) {
  const script = `
import TopShot from ${TOPSHOT_ADDR}
access(all) fun main(playID: UInt32): {String: String} {
    let result: {String: String} = {}
    let fields = ["FullName", "TeamAtMoment", "PlayCategory", "PlayType", "DateOfMoment", "NbaSeason", "AwayTeamName", "HomeTeamName", "TotalYearsExperience", "JerseyNumber"]
    for field in fields {
        if let v = TopShot.getPlayMetaDataByField(playID: playID, field: field) {
            result[field] = v
        }
    }
    return result
}`;
  const result = await flowScript(script, [{ type: "UInt32", value: String(playID) }]);
  const out = {};
  for (const entry of result.value) out[entry.key.value] = entry.value.value;
  return {
    playerName: out.FullName || null,
    team: out.TeamAtMoment || null,
    playCategory: out.PlayCategory || out.PlayType || null,
    dateOfMoment: out.DateOfMoment || null,
    isRookieYear: out.TotalYearsExperience === "0",
    nbaSeason: out.NbaSeason || null,
    matchup: out.AwayTeamName && out.HomeTeamName ? `${out.AwayTeamName} @ ${out.HomeTeamName}` : null,
    jerseyNumber: /^\d+$/.test(out.JerseyNumber || "") ? parseInt(out.JerseyNumber, 10) : null
  };
}
function editionKey(setID, playID) {
  return `edition:${setID}_${playID}`;
}
async function loadEdition(kv, setID, playID, imageURL) {
  const raw = await kv.get(editionKey(setID, playID));
  if (raw) return JSON.parse(raw);
  const [setName, playIdentity] = await Promise.all([getSetName(setID), getPlayIdentity(playID)]);
  return {
    setID,
    playID,
    setName,
    imageURL: imageURL || null,
    ...playIdentity,
    league: deriveLeague(setName, playIdentity.team),
    activeListings: {},
    salesHistory: [],
    lowAsk: null,
    lastSale: null,
    lastSaleDate: null
  };
}
var LOW_ASK_HISTORY_CAP = 120;
async function saveEdition(kv, edition) {
  const prices = Object.values(edition.activeListings).map((l) => l.price);
  edition.lowAsk = prices.length ? Math.min(...prices) : null;
  edition.activeListingCount = prices.length;
  edition.lowAskSerial = null;
  edition.lowAskNftID = null;
  if (edition.lowAsk != null) {
    const cheapest = Object.entries(edition.activeListings).find(([, l]) => l.price === edition.lowAsk);
    edition.lowAskSerial = cheapest?.[1]?.serial ?? null;
    edition.lowAskNftID = cheapest?.[0] ?? null;
  }
  if (!edition.lowAskHistory) edition.lowAskHistory = [];
  const today = new Date().toISOString().slice(0, 10);
  const lastEntry = edition.lowAskHistory[edition.lowAskHistory.length - 1];
  if (edition.lowAsk != null && (!lastEntry || lastEntry.date !== today)) {
    edition.lowAskHistory.push({ date: today, lowAsk: edition.lowAsk });
    if (edition.lowAskHistory.length > LOW_ASK_HISTORY_CAP) {
      edition.lowAskHistory = edition.lowAskHistory.slice(-LOW_ASK_HISTORY_CAP);
    }
  } else if (edition.lowAsk != null && lastEntry && lastEntry.date === today) {
    lastEntry.lowAsk = edition.lowAsk;
  }
  let dealScore = null;
  if (edition.salesHistory.length) {
    const recent = edition.salesHistory.slice(-SALES_HISTORY_CAP);
    edition.salesHistory = recent;
    const salePrices = recent.map((s) => s.price);
    const sorted = [...salePrices].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    edition.marketValue = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    edition.avgSalePrice = salePrices.reduce((sum, p) => sum + p, 0) / salePrices.length;
    edition.valueConfidence = salePrices.length >= 10 ? "High" : salePrices.length >= 3 ? "Some" : "Thin";
    if (edition.lowAsk != null && edition.marketValue) {
      edition.discountToMarket = (edition.marketValue - edition.lowAsk) / edition.marketValue;
    }
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1e3;
    const salesLast30d = recent.filter((s) => new Date(s.date).getTime() >= thirtyDaysAgo);
    edition.sales30d = salesLast30d.length;
    edition.volume30d = salesLast30d.reduce((sum, s) => sum + s.price, 0);
    edition.sales30dCapped = salesLast30d.length === SALES_HISTORY_CAP;
    if (edition.discountToMarket != null) {
      const confidenceMultiplier = edition.valueConfidence === "High" ? 1 : edition.valueConfidence === "Some" ? 0.7 : 0.4;
      const liquidityMultiplier = Math.min(1, 0.5 + edition.sales30d * 0.1);
      dealScore = edition.discountToMarket * 100 * confidenceMultiplier * liquidityMultiplier;
    }
  }
  let bumps = 0;
  const bumpReasons = [];
  if (edition.isSuperstar) { bumps += 20; bumpReasons.push("Superstar"); }
  if (edition.isRookieDebut) { bumps += 15; bumpReasons.push("Rookie Debut"); }
  if (edition.jerseyNumber != null && edition.lowAskSerial === edition.jerseyNumber) { bumps += 15; bumpReasons.push("Jersey Match"); }
  if (edition.lowAskSerial === 1) { bumps += 15; bumpReasons.push("#1 Serial"); }
  if (edition.circulation != null && edition.lowAskSerial === edition.circulation) { bumps += 10; bumpReasons.push("Perfect Serial"); }
  if (edition.isRookieYear) { bumps += 5; bumpReasons.push("Rookie Year"); }
  edition.tomeScoreBumps = bumpReasons;
  edition.tomeScore = dealScore != null || bumps > 0 ? Math.round((dealScore || 0) + bumps) : null;
  await kv.put(editionKey(edition.setID, edition.playID), JSON.stringify(edition));
}
// Listings and sales, in the order they happened on chain. A sale followed by the
// buyer relisting in the same range must leave the new listing in place, so the two
// event types are merged and sorted rather than applied one type after the other.
export function orderEvents(available, completed) {
  const all = [
    ...available.map((ev) => ({ ...ev, kind: "available" })),
    ...completed.map((ev) => ({ ...ev, kind: "completed" }))
  ];
  return all.sort((a, b) => a.blockHeight - b.blockHeight || (a.txIndex || 0) - (b.txIndex || 0) || (a.eventIndex || 0) - (b.eventIndex || 0));
}
// Applies ordered events within a budget, and only ever stops at the end of a
// block, so the checkpoint never skips events that weren't applied. Returns the
// last block whose events were all applied (null if none were), and whether the
// budget ran out before the list did. apply(ev) returns true if it counted.
export async function applyEventsWithinBudget(events, budget, apply) {
  let processed = 0;
  let lastFullBlock = null;
  let lastTimestamp = null;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (processed >= budget && ev.blockHeight !== events[i - 1]?.blockHeight) {
      return { processed, lastFullBlock, lastTimestamp, stoppedEarly: true };
    }
    if (await apply(ev)) processed++;
    if (events[i + 1]?.blockHeight !== ev.blockHeight) {
      lastFullBlock = ev.blockHeight;
      lastTimestamp = ev.blockTimestamp;
    }
  }
  return { processed, lastFullBlock, lastTimestamp, stoppedEarly: false };
}
async function runIndexPass(env) {
  const kv = env.TOPSHOT_KV;
  const sealed = await latestSealed();
  const latest = sealed.height;
  const checkpointRaw = await kv.get("checkpoint:events");
  const firstStart = checkpointRaw ? parseInt(checkpointRaw, 10) + 1 : latest - 50;
  if (firstStart > latest) return { skipped: true, reason: "no new blocks", touched: [] };
  const identityCache = {};
  const editionCache = {};
  async function getIdentity(nftID, ownerAddress) {
    if (identityCache[nftID]) return identityCache[nftID];
    const kvHit = await kv.get(`moment:${nftID}`);
    if (kvHit) {
      identityCache[nftID] = JSON.parse(kvHit);
      return identityCache[nftID];
    }
    if (!ownerAddress) return null;
    const resolved = await resolveMomentIdentity(ownerAddress, nftID);
    if (resolved) {
      await kv.put(`moment:${nftID}`, JSON.stringify(resolved));
      identityCache[nftID] = resolved;
    }
    return resolved;
  }
  async function getEditionCached(setID, playID, imageURL) {
    const key = `${setID}_${playID}`;
    if (!editionCache[key]) editionCache[key] = await loadEdition(kv, setID, playID, imageURL);
    return editionCache[key];
  }
  async function apply(ev) {
    if (!isTopShotEvent(ev.fields)) return false;
    const nftID = fieldStr(ev.fields, "nftID");
    if (!nftID) return false;
    if (ev.kind === "available") {
      const sellerAddress = fieldStr(ev.fields, "storefrontAddress");
      const price = parseFloat(fieldStr(ev.fields, "salePrice"));
      if (isNaN(price)) return false;
      const identity = await getIdentity(nftID, sellerAddress);
      if (!identity) return false;
      const edition = await getEditionCached(identity.setID, identity.playID, identity.imageURL);
      edition.activeListings[nftID] = { price, sellerAddress, blockTimestamp: ev.blockTimestamp, serial: identity.serialNumber };
      return true;
    }
    const identity = await getIdentity(nftID, null);
    if (!identity) return false;
    const edition = await getEditionCached(identity.setID, identity.playID);
    delete edition.activeListings[nftID];
    const purchasedField = ev.fields.purchased;
    const purchased = purchasedField?.value === true || purchasedField?.value === "true";
    if (purchased) {
      const price = parseFloat(fieldStr(ev.fields, "salePrice"));
      if (!isNaN(price)) {
        edition.salesHistory.push({ price, date: ev.blockTimestamp, nftID, serial: identity.serialNumber });
        edition.lastSale = price;
        edition.lastSaleDate = ev.blockTimestamp;
      }
    }
    return true;
  }
  let done = firstStart - 1;
  let doneTime = null;
  let processed = 0;
  let chunks = 0;
  let eventsAvailable = 0;
  let eventsCompleted = 0;
  let stoppedEarly = false;
  while (done < latest && chunks < MAX_CHUNKS_PER_RUN && processed < MAX_EVENTS_PER_RUN) {
    const start = done + 1;
    const end = Math.min(start + MAX_BLOCK_RANGE - 1, latest);
    const [available, completed] = await Promise.all([
      getEvents(`${STOREFRONT_TYPE}.ListingAvailable`, start, end),
      getEvents(`${STOREFRONT_TYPE}.ListingCompleted`, start, end)
    ]);
    chunks++;
    eventsAvailable += available.length;
    eventsCompleted += completed.length;
    const r = await applyEventsWithinBudget(orderEvents(available, completed), MAX_EVENTS_PER_RUN - processed, apply);
    processed += r.processed;
    if (r.stoppedEarly) {
      stoppedEarly = true;
      if (r.lastFullBlock != null) {
        done = r.lastFullBlock;
        doneTime = r.lastTimestamp;
      }
      break;
    }
    done = end;
    doneTime = end === latest ? sealed.timestamp : r.lastTimestamp || doneTime;
  }
  const inventoryRaw = await kv.get("sets:inventory");
  const inventory = inventoryRaw ? JSON.parse(inventoryRaw) : {};
  const playerIndexRaw = await kv.get("players:index");
  const playerIndex = playerIndexRaw ? JSON.parse(playerIndexRaw) : {};
  for (const e of Object.values(editionCache)) {
    e.circulation = inventory[e.setID]?.circulationByPlay?.[String(e.playID)] ?? null;
    e.isSuperstar = playerIndex[e.playerName]?.isSuperstar ?? false;
    e.isRookieDebut = isRookieDebutSet(e.setName);
  }
  await Promise.all(Object.values(editionCache).map((e) => saveEdition(kv, e)));
  if (done >= firstStart) {
    await kv.put("checkpoint:events", String(done));
    // When the index has read the chain up to: what "prices as of" means.
    if (doneTime) await kv.put("checkpoint:time", doneTime);
  }
  return {
    fromHeight: firstStart,
    toHeight: done,
    latest,
    lagBlocks: latest - done,
    chunks,
    stoppedEarly,
    eventsAvailable,
    eventsCompleted,
    processed,
    editionsTouched: Object.keys(editionCache).length,
    touched: Object.values(editionCache)
  };
}
var SUPERSTAR_MIN_COMMONS = 2;
var SUPERSTAR_PERCENTILE = 0.9;
async function buildPlayerIndex(env) {
  const kv = env.TOPSHOT_KV;
  const editions = await loadAllEditions(kv);
  const inventoryRaw = await kv.get("sets:inventory");
  const inventory = inventoryRaw ? JSON.parse(inventoryRaw) : {};
  const byPlayer = {};
  for (const e of editions) {
    const tier = editionTier(e, inventory);
    if (tier !== "Common" || !e.playerName) continue;
    const value = e.marketValue ?? e.lowAsk;
    if (value == null) continue;
    if (!byPlayer[e.playerName]) byPlayer[e.playerName] = [];
    byPlayer[e.playerName].push(value);
  }
  const playerMedians = [];
  for (const [playerName, values] of Object.entries(byPlayer)) {
    if (values.length < SUPERSTAR_MIN_COMMONS) continue;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    playerMedians.push({ playerName, median, sampleSize: values.length });
  }
  playerMedians.sort((a, b) => a.median - b.median);
  const thresholdIndex = Math.floor(playerMedians.length * SUPERSTAR_PERCENTILE);
  const thresholdValue = playerMedians[thresholdIndex]?.median ?? Infinity;
  const playerIndex = {};
  for (const p of playerMedians) {
    playerIndex[p.playerName] = {
      commonMedianValue: p.median,
      sampleSize: p.sampleSize,
      isSuperstar: p.median >= thresholdValue
    };
  }
  await kv.put("players:index", JSON.stringify(playerIndex));
  return {
    playersRanked: playerMedians.length,
    superstarCount: Object.values(playerIndex).filter((p) => p.isSuperstar).length,
    thresholdValue
  };
}
async function runSetSweep(env, maxSetID) {
  const kv = env.TOPSHOT_KV;
  const inventory = {};
  for (let setID = 1; setID <= maxSetID; setID++) {
    const name = await getSetName(setID);
    if (!name) continue;
    const stats = await getSetCirculationStats(setID);
    const tier = inventoryTier(setID, name, stats);
    inventory[setID] = { name, tier, tierVerified: !!verifiedSetLabel(setID), ...stats };
  }
  await kv.put("sets:inventory", JSON.stringify(inventory));
  return { setsFound: Object.keys(inventory).length };
}
async function checkEdgeAccess(request, env) {
  const sharedKeys = (env.TOME_SUBSCRIBER_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
  const providedKey = request.headers.get("X-Tome-Key") || new URL(request.url).searchParams.get("key");
  if (providedKey && sharedKeys.includes(providedKey)) return true;
  const sid = request.headers.get("X-Tome-Sub") || new URL(request.url).searchParams.get("sid");
  if (!sid || !env.AUTH) return false;
  try {
    const res = await env.AUTH.fetch(
      `https://internal/auth/subscription?sid=${encodeURIComponent(sid)}&need=edge`,
      { headers: { "X-Internal-Token": env.TOME_INTERNAL_TOKEN } }
    );
    if (!res.ok) return false;
    const data = await res.json();
    return data.authorized === true;
  } catch {
    return false;
  }
}
function checkAdminAuth(request, env) {
  if (!env.TOME_ADMIN_TOKEN) return false;
  const token = request.headers.get("X-Admin-Token") || new URL(request.url).searchParams.get("adminToken");
  return !!token && token === env.TOME_ADMIN_TOKEN;
}
async function listAllKeys(kv, prefix) {
  let keys = [];
  let cursor;
  do {
    const page = await kv.list({ prefix, cursor });
    keys = keys.concat(page.keys);
    cursor = page.list_complete ? void 0 : page.cursor;
  } while (cursor);
  return keys;
}
async function loadAllEditions(kv) {
  const keys = await listAllKeys(kv, "edition:");
  const editions = [];
  for (let i = 0; i < keys.length; i += SNAPSHOT_READ_CONCURRENCY) {
    const batch = keys.slice(i, i + SNAPSHOT_READ_CONCURRENCY);
    const raws = await Promise.all(batch.map((key) => kv.get(key.name)));
    for (const raw of raws) {
      if (raw) editions.push(JSON.parse(raw));
    }
  }
  return editions;
}
// NEW: patch only the touched editions into the stored snapshot (a few KV reads per run).
async function updateEditionsSnapshot(env, touched) {
  const kv = env.TOPSHOT_KV;
  if (!touched || !touched.length) return { skipped: true, reason: "no editions touched" };
  const [raw, inventoryRaw] = await Promise.all([
    kv.get(EDITIONS_SNAPSHOT_KEY),
    kv.get("sets:inventory")
  ]);
  const snapshot = raw ? JSON.parse(raw) : { editions: [] };
  const inventory = inventoryRaw ? JSON.parse(inventoryRaw) : {};
  const byKey = new Map(snapshot.editions.map((e) => [e.setID + "_" + e.playID, e]));
  for (const e of touched) {
    const circulation = inventory[e.setID]?.circulationByPlay?.[String(e.playID)] ?? null;
    byKey.set(e.setID + "_" + e.playID, {
      ...e,
      circulation,
      tier: editionTier({ ...e, circulation }, inventory)
    });
  }
  snapshot.editions = [...byKey.values()];
  snapshot.builtAt = new Date().toISOString();
  await kv.put(EDITIONS_SNAPSHOT_KEY, JSON.stringify(snapshot));
  return { editionsSnapshotted: snapshot.editions.length, patched: touched.length };
}
// Full rebuild: admin routes only.
async function rebuildEditionsSnapshot(env) {
  const kv = env.TOPSHOT_KV;
  const editions = await loadAllEditions(kv);
  const inventoryRaw = await kv.get("sets:inventory");
  const inventory = inventoryRaw ? JSON.parse(inventoryRaw) : {};
  for (const e of editions) {
    e.circulation = inventory[e.setID]?.circulationByPlay?.[String(e.playID)] ?? null;
    e.tier = editionTier(e, inventory);
  }
  await kv.put(EDITIONS_SNAPSHOT_KEY, JSON.stringify({ builtAt: new Date().toISOString(), editions }));
  return { editionsSnapshotted: editions.length };
}
// ---- Pro-night set eligibility (internal) ------------------------------------
// GET /api/topshot/eligible?sets=A,B&season=2026-27[&league=NBA]
// GET /api/topshot/eligible?badge=rookie_debut|rookie_year|top_shot_debut[&season=2026-27][&league=NBA]
// season is optional everywhere: omit it when any year's Moment qualifies.
// Internal only: X-Tome-Internal must equal TOME_INTERNAL_TOKEN.
//
// Coverage: the editions snapshot only knows editions that have been LISTED
// since the indexer started, so it can't answer "does a Moment exist". The set
// sweep (sets:inventory) knows every playID minted into every set, straight
// from Flow. So: set name -> setIDs (inventory) -> playIDs -> play identity.
// Identities come from the editions snapshot when present, then a permanent
// plays:index map (one KV value), then Flow (getPlayIdentity), at most
// ELIG_PLAY_BUDGET Flow calls per request. Until every candidate play is
// resolved the answer is complete:false (not cached) and the caller treats the
// night as unverified; repeated calls finish the job.
var ELIG_CACHE_PREFIX = "elig:";
var ELIG_CACHE_TTL_S = 6 * 60 * 60;
var ELIG_PLAY_BUDGET = 40; // Flow script calls per request (stays under the Free plan's 50 subrequests)
var PLAYS_INDEX_KEY = "plays:index"; // { playID: {playerName, team, nbaSeason, isRookieYear} } -- one KV value, so a full-catalog lookup stays far under the per-invocation KV operation limit
// top_shot_debut: every player with any Moment has a Top Shot Debut Moment
// (his first on the platform), so it resolves to "has at least one Moment".
var RESOLVABLE_BADGES = new Set(["rookie_debut", "rookie_year", "top_shot_debut"]);

function eligJson(body, status = 200) {
  return Response.json(body, { status });
}

function parseEligibleQuery(url) {
  const sets = (url.searchParams.get("sets") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const season = (url.searchParams.get("season") || "").trim() || null;
  const badge = (url.searchParams.get("badge") || "").trim().toLowerCase() || null;
  const leagueRaw = (url.searchParams.get("league") || "").trim().toUpperCase();
  const league = leagueRaw === "NBA" || leagueRaw === "WNBA" ? leagueRaw : null;
  return { sets, season, badge, league };
}

function eligCacheKey(q) {
  const sets = q.sets.map((s) => s.toLowerCase()).sort().join("|");
  return `${ELIG_CACHE_PREFIX}${sets}#${q.season || ""}#${q.badge || ""}#${q.league || ""}`;
}

async function handleEligible(request, env, url) {
  const token = request.headers.get("X-Tome-Internal");
  // Trimmed on both sides: a secret piped in from PowerShell can carry a
  // trailing newline, which can make every call answer 401.
  if (!env.TOME_INTERNAL_TOKEN || !token || token.trim() !== String(env.TOME_INTERNAL_TOKEN).trim()) {
    return eligJson({ error: "unauthorized" }, 401);
  }
  const q = parseEligibleQuery(url);
  if (!q.sets.length && !q.badge) return eligJson({ error: "pass sets= or badge=" }, 400);
  if (q.badge && !RESOLVABLE_BADGES.has(q.badge)) {
    // Challenge / Leaderboard / Crafting reward badges aren't in the index.
    return eligJson({ resolvable: false, badge: q.badge, reason: "badge is not resolvable from the Top Shot index" });
  }

  const kv = env.TOPSHOT_KV;
  const cacheKey = eligCacheKey(q) + "#g" + ((await kv.get("elig:gen")) || "");
  const cached = await kv.get(cacheKey);
  if (cached && url.searchParams.get("fresh") !== "1") return new Response(cached, { headers: { "Content-Type": "application/json" } });

  const inventoryRaw = await kv.get("sets:inventory");
  const inventory = inventoryRaw ? JSON.parse(inventoryRaw) : {};
  const snapshotRaw = await kv.get(EDITIONS_SNAPSHOT_KEY);
  const snapshot = snapshotRaw ? JSON.parse(snapshotRaw) : null;

  // Known play identities from the editions snapshot (keyed by playID).
  const known = new Map();
  for (const e of snapshot?.editions || []) {
    if (e.playID != null && e.playerName && !known.has(String(e.playID))) {
      known.set(String(e.playID), { playerName: e.playerName, team: e.team || null, nbaSeason: e.nbaSeason || null, isRookieYear: !!e.isRookieYear });
    }
  }

  // Candidate sets.
  const wanted = new Set(q.sets.map((s) => s.toLowerCase()));
  const candidateSets = [];
  const matchedNames = new Set();
  for (const [setID, s] of Object.entries(inventory)) {
    const name = String(s.name || "").trim();
    let take = false;
    if (q.sets.length && wanted.has(name.toLowerCase())) take = true;
    if (q.badge === "rookie_debut" && isRookieDebutSet(name)) take = true;
    if (q.badge === "rookie_year" || q.badge === "top_shot_debut") {
      // Any season: every set. With season=, only sets holding at least one
      // known play from that season (keeps the lookup small).
      take = q.season ? Object.keys(s.circulationByPlay || {}).some((pid) => known.get(pid)?.nbaSeason === q.season) : true;
    }
    if (q.league && take && deriveLeague(name, null) === "WNBA" && q.league === "NBA") take = false;
    if (take) {
      candidateSets.push({ setID: Number(setID), name, playIDs: Object.keys(s.circulationByPlay || {}) });
      matchedNames.add(name.toLowerCase());
    }
  }
  const unknownSets = q.sets.filter((s) => !matchedNames.has(s.toLowerCase()));

  // Resolve every candidate play's identity (snapshot -> plays:index -> Flow).
  let flowCalls = 0;
  let pending = 0;
  let indexChanged = false;
  const playsIndexRaw = await kv.get(PLAYS_INDEX_KEY);
  const playsIndex = playsIndexRaw ? JSON.parse(playsIndexRaw) : {};
  const identities = new Map();
  for (const cs of candidateSets) {
    for (const pid of cs.playIDs) {
      if (identities.has(pid)) continue;
      let id = known.get(pid) || playsIndex[pid] || null;
      if (!id && flowCalls < ELIG_PLAY_BUDGET) {
        try {
          flowCalls++;
          const p = await getPlayIdentity(Number(pid));
          id = { playerName: p.playerName, team: p.team, nbaSeason: p.nbaSeason, isRookieYear: !!p.isRookieYear };
          playsIndex[pid] = id;
          indexChanged = true;
        } catch (err) {
          id = null;
        }
      }
      if (id) identities.set(pid, id);
      else pending++;
    }
  }

  if (indexChanged) await kv.put(PLAYS_INDEX_KEY, JSON.stringify(playsIndex));

  // Join.
  const byName = new Map();
  for (const cs of candidateSets) {
    for (const pid of cs.playIDs) {
      const id = identities.get(pid);
      if (!id || !id.playerName) continue;
      if (q.season && id.nbaSeason !== q.season) continue;
      if (q.badge === "rookie_year" && !id.isRookieYear) continue;
      if (q.league && deriveLeague(cs.name, id.team) !== q.league) continue;
      const key = normalizeName(id.playerName);
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, { name: id.playerName, team: id.team || null, sets: [] });
      const rec = byName.get(key);
      if (!rec.sets.includes(cs.name)) rec.sets.push(cs.name);
    }
  }
  const players = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  const complete = pending === 0;
  // Players found per requested set name (after season/league filters), so a
  // caller can tell "set exists but has no Moments for this season yet".
  const setCounts = {};
  for (const name of q.sets) setCounts[name] = 0;
  for (const rec of players) {
    for (const sn of rec.sets) {
      const req = q.sets.find((n) => n.toLowerCase() === sn.toLowerCase());
      if (req) setCounts[req]++;
    }
  }
  const body = {
    resolvable: true,
    complete,
    pending,
    sets: q.sets,
    badge: q.badge,
    season: q.season,
    league: q.league,
    matchedSets: candidateSets.map((c) => ({ setID: c.setID, name: c.name, plays: c.playIDs.length })),
    unknownSets,
    setCounts,
    players,
    count: players.length,
    indexedAt: snapshot?.builtAt || null,
    inventorySets: Object.keys(inventory).length,
    generatedAt: new Date().toISOString(),
  };
  const text = JSON.stringify(body);
  if (complete) await kv.put(cacheKey, text, { expirationTtl: ELIG_CACHE_TTL_S });
  return new Response(text, { headers: { "Content-Type": "application/json" } });
}

// Incremental set sweep: adds/refreshes setIDs [from, to] in sets:inventory
// without re-reading every older set (new seasons' sets land at the top).
// POST /admin/sweep-sets-range?from=280&to=320   (X-Admin-Token)
async function runSetSweepRange(env, fromID, toID) {
  const kv = env.TOPSHOT_KV;
  const raw = await kv.get("sets:inventory");
  const inventory = raw ? JSON.parse(raw) : {};
  let added = 0;
  let calls = 0;
  for (let setID = fromID; setID <= toID && calls < 44; setID++) {
    calls++;
    const name = await getSetName(setID);
    if (!name) continue;
    calls++;
    const stats = await getSetCirculationStats(setID);
    const tier = inventoryTier(setID, name, stats);
    inventory[setID] = { name, tier, tierVerified: !!verifiedSetLabel(setID), ...stats };
    added++;
  }
  await kv.put("sets:inventory", JSON.stringify(inventory));
  // Eligibility answers are cached per query; a changed inventory makes them stale.
  if (added) await kv.put("elig:gen", String(Date.now()));
  return { from: fromID, to: toID, setsAdded: added, flowCalls: calls, inventorySets: Object.keys(inventory).length, stoppedEarly: calls >= 44 };
}

// Picks up sets released since the last sweep (a new season's Rookie Debut, etc.)
// and re-reads recent sets that were empty when swept (announced, not minted yet).
// Runs from its own cron so it never competes with the index pass for subrequests.
async function autoSweepNewSets(env) {
  const raw = await env.TOPSHOT_KV.get("sets:inventory");
  const inv = raw ? JSON.parse(raw) : {};
  const ids = Object.keys(inv).map(Number);
  const maxID = ids.length ? Math.max(...ids) : 0;
  if (!maxID) return null;
  const empty = ids.filter((id) => id > maxID - 30 && !Object.keys(inv[id].circulationByPlay || {}).length).sort((a, b) => a - b);
  const from = empty.length ? empty[0] : maxID + 1;
  return runSetSweepRange(env, from, maxID + 8);
}

// Edge gate for reader-facing routes (collection view). Same rules as the Fast
// Break worker: a Beehiiv subscription id (X-Tome-Sub / ?sid=) checked with
// tome-proxy over the AUTH binding (need=edge; Bundle includes Edge), or a
// shared key from TOME_SUBSCRIBER_KEYS (X-Tome-Key / ?key=), or the admin token.
// NOTE: checkEdgeAccess above sends X-Internal-Token and reads `authorized`,
// which tome-proxy doesn't use (it wants X-Tome-Internal and answers
// `allowed`), so its sid path never passes. Left as-is; this gate is separate.
async function edgeGate(request, url, env) {
  if (checkAdminAuth(request, env)) return null;
  const keys = String(env.TOME_SUBSCRIBER_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
  const key = request.headers.get("X-Tome-Key") || url.searchParams.get("key") || "";
  if (key && keys.includes(key)) return null;
  const sid = (request.headers.get("X-Tome-Sub") || url.searchParams.get("sid") || "").trim();
  if (sid && env.AUTH && env.TOME_INTERNAL_TOKEN) {
    try {
      const res = await env.AUTH.fetch(new Request(
        "https://tome-proxy/auth/subscription?sid=" + encodeURIComponent(sid) + "&need=edge",
        { headers: { "X-Tome-Internal": env.TOME_INTERNAL_TOKEN } }
      ));
      if (res.status === 503) return Response.json({ error: "Could not verify your subscription right now. Try again in a minute.", retry: true }, { status: 503 });
      if (res.ok) {
        const body = await res.json();
        if (body && body.allowed) return null;
        return Response.json({ error: "The collection view is part of Tome Edge.", locked: true, reason: body?.reason || "unknown" }, { status: 401 });
      }
    } catch {
      return Response.json({ error: "Could not verify your subscription right now. Try again in a minute.", retry: true }, { status: 503 });
    }
  }
  return Response.json({ error: "The collection view is part of Tome Edge.", locked: true }, { status: 401 });
}

function withCors(response) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, X-Tome-Key, X-Tome-Sub, X-Admin-Token");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
var SET_SWEEP_CRON = "2-52/10 * * * *";
// Top Shot Atlas price crawl, one slice per run (see atlas.js).
var ATLAS_CRON = "4-54/10 * * * *";
function atlasPagesPerRun(env) {
  const n = parseInt(env.ATLAS_PAGES_PER_RUN || "", 10);
  return n > 0 ? Math.min(n, 200) : 40;
}
export default {
  async scheduled(event, env, ctx) {
    if (event.cron === SET_SWEEP_CRON) {
      ctx.waitUntil(autoSweepNewSets(env).catch((err) => console.log("set sweep failed", String(err).slice(0, 200))));
      return;
    }
    if (event.cron === ATLAS_CRON) {
      ctx.waitUntil(runAtlasSlice(env, { pages: atlasPagesPerRun(env) })
        .then((r) => console.log("atlas slice", JSON.stringify(r)))
        .catch((err) => console.log("atlas slice failed", String(err).slice(0, 200))));
      return;
    }
    ctx.waitUntil((async () => {
      const result = await runIndexPass(env);
      await updateEditionsSnapshot(env, result.touched);
    })());
  },
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }));
    }
    const response = await handleRequest(request, env);
    return withCors(response);
  }
};

// Rows the low-ask readers work from. From our own Flow index (the editions
// snapshot), the tier is the verified set tier; an edition with no verified tier
// is left out rather than shown under a guess.
function snapshotRows(snapshot) {
  return (snapshot?.editions || []).map((e) => ({
    playerName: e.playerName, league: e.league, setName: e.setName || null,
    tier: verifiedTier(e.setID, e.circulation), lowAsk: e.lowAsk, listings: e.activeListingCount ?? null
  }));
}
// Atlas rows when a fresh Atlas crawl is passed in, otherwise our index.
function lowAskRows(snapshot, atlas) {
  return atlas ? atlasRows(atlas) : snapshotRows(snapshot);
}

// Lowest current Common/Fandom listing per player (Run 5 Historic: you need a
// Moment to play a player, and Common/Fandom is the cheapest tier). Plain market
// data for the Fast Break Historic tables: no filtering or picking is done on it.
// Coverage: Atlas lists every edition with a listing; our own index knows only
// editions it has seen listed since indexing began, so a player can show no price.
export function commonFandomLowAsks(snapshot, names, atlas = null) {
  const want = names && names.length ? new Set(names.map((n) => normalizeName(n))) : null;
  const out = {};
  for (const e of lowAskRows(snapshot, atlas)) {
    if (e.lowAsk == null || !e.playerName) continue;
    if (e.league && String(e.league).toUpperCase() !== "NBA") continue;
    const tier = e.tier;
    if (tier !== "Common" && tier !== "Fandom") continue;
    const k = normalizeName(e.playerName);
    if (want && !want.has(k)) continue;
    const cur = out[k];
    if (!cur || e.lowAsk < cur.lowAsk) out[k] = { name: e.playerName, lowAsk: e.lowAsk, setName: e.setName || null, tier, listings: e.listings ?? null };
  }
  return out;
}
// Lowest NBA listing per player across every tier, with the tier of that
// listing (C/F, R, L, U; no price-based tier). Also the lowest per tier, for a
// tooltip. Market data only: nothing here picks, filters or ranks players by price.
const TIER_CODE = { Common: "C/F", Fandom: "C/F", Rare: "R", Legendary: "L", Ultimate: "U" };
export function momentLowAsks(snapshot, names, atlas = null) {
  const want = names && names.length ? new Set(names.map((n) => normalizeName(n))) : null;
  const out = {};
  for (const e of lowAskRows(snapshot, atlas)) {
    if (e.lowAsk == null || !e.playerName) continue;
    if (e.league && String(e.league).toUpperCase() !== "NBA") continue;
    const code = TIER_CODE[e.tier];
    if (!code) continue;
    const k = normalizeName(e.playerName);
    if (want && !want.has(k)) continue;
    const cur = (out[k] ||= { name: e.playerName, lowAsk: null, tier: null, setName: null, byTier: {} });
    if (cur.byTier[code] == null || e.lowAsk < cur.byTier[code]) cur.byTier[code] = e.lowAsk;
    if (cur.lowAsk == null || e.lowAsk < cur.lowAsk) Object.assign(cur, { lowAsk: e.lowAsk, tier: code, setName: e.setName || null });
  }
  return out;
}
async function atlasHealth(env) {
  const [pricesRaw, crawlRaw] = await Promise.all([env.TOPSHOT_KV.get(ATLAS_PRICES_KEY), env.TOPSHOT_KV.get(ATLAS_CRAWL_KEY)]);
  const prices = pricesRaw ? JSON.parse(pricesRaw) : null;
  const crawl = crawlRaw ? JSON.parse(crawlRaw) : null;
  return {
    pricesAsOf: prices?.asOf ?? null,
    finishedAt: prices?.finishedAt ?? null,
    editions: prices?.count ?? null,
    inUse: !!freshAtlas(prices),
    crawlStartedAt: crawl?.startedAt ?? null,
    crawlOffset: crawl?.startedAt ? crawl.offset : null,
    lastError: crawl?.lastError ?? null
  };
}
async function readAtlas(env) {
  const raw = await env.TOPSHOT_KV.get(ATLAS_PRICES_KEY);
  return freshAtlas(raw ? JSON.parse(raw) : null);
}
async function handleCfLowAsk(request, env, url) {
  const token = request.headers.get("X-Tome-Internal");
  if (!env.TOME_INTERNAL_TOKEN || !token || token.trim() !== String(env.TOME_INTERNAL_TOKEN).trim()) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const names = (url.searchParams.get("names") || "").split("|").map((s) => s.trim()).filter(Boolean);
  const pick = url.pathname.endsWith("/moment-lowask") ? momentLowAsks : commonFandomLowAsks;
  // Top Shot's Atlas read service first, while its last full crawl is fresh.
  // asOf is when that crawl started, so "prices as of" never overstates freshness.
  const atlas = await readAtlas(env);
  if (atlas) return Response.json({ asOf: atlas.asOf, source: "atlas", players: pick(null, names, atlas) });
  const snapshotRaw = await env.TOPSHOT_KV.get(EDITIONS_SNAPSHOT_KEY);
  const snapshot = snapshotRaw ? JSON.parse(snapshotRaw) : null;
  // asOf is how far the index has read the chain, not when the snapshot was last
  // written, so a lagging index shows an honest (older) "prices as of" time.
  const readThrough = await env.TOPSHOT_KV.get("checkpoint:time");
  return Response.json({ asOf: readThrough || snapshot?.builtAt || null, source: "index", players: pick(snapshot, names) });
}
async function handleRequest(request, env) {
  const url = new URL(request.url);
  if (url.pathname === "/health") {
    const checkpoint = await env.TOPSHOT_KV.get("checkpoint:events");
    const checkpointTime = await env.TOPSHOT_KV.get("checkpoint:time");
    const snapshotRaw = await env.TOPSHOT_KV.get(EDITIONS_SNAPSHOT_KEY);
    const snapshot = snapshotRaw ? JSON.parse(snapshotRaw) : null;
    let lagBlocks = null;
    try {
      lagBlocks = (await latestSealed()).height - parseInt(checkpoint, 10);
    } catch {}
    return Response.json({
      ok: true,
      checkpoint,
      checkpointTime,
      lagBlocks,
      snapshotEditions: snapshot?.editions?.length ?? null,
      snapshotBuiltAt: snapshot?.builtAt ?? null,
      atlas: await atlasHealth(env)
    });
  }
  // POST /admin/atlas-run?pages=5  (X-Admin-Token): one Atlas crawl slice now.
  if (url.pathname === "/admin/atlas-run" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const pages = Math.min(Math.max(parseInt(url.searchParams.get("pages") || "5", 10) || 5, 1), 200);
    return Response.json(await runAtlasSlice(env, { pages }));
  }
  if (url.pathname === "/admin/run-index" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const result = await runIndexPass(env);
    const snap = await updateEditionsSnapshot(env, result.touched);
    delete result.touched;
    return Response.json({ ...result, snapshot: snap });
  }
  // Admin-only: what Top Shot's public API answers for a username lookup from
  // this Worker (status + first 400 chars), to tell an outage from a block.
  if (url.pathname === "/admin/username-probe" && request.method === "GET") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const u = (url.searchParams.get("u") || "").trim();
    if (!u) return Response.json({ error: "pass u=<Top Shot username>" }, { status: 400 });
    const t0 = Date.now();
    try {
      const res = await queryTopShotProfile(u);
      const text = await res.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      const info = parsed?.data?.getUserProfileByUsername?.publicInfo || null;
      return Response.json({
        status: res.status,
        ms: Date.now() - t0,
        server: res.headers.get("server"),
        cfRay: res.headers.get("cf-ray"),
        resolved: !!info?.flowAddress,
        username: info?.username || null,
        errors: parsed?.errors?.map((e) => e.message).slice(0, 3) || null,
        snippet: info ? null : text.slice(0, 400),
      });
    } catch (err) {
      return Response.json({ status: null, ms: Date.now() - t0, error: String(err).slice(0, 200) });
    }
  }
  if (url.pathname === "/api/topshot/collection" && request.method === "GET") {
    return handleCollection(request, env, url, edgeGate, { getPlayIdentity, getSetName });
  }
  if (url.pathname === "/api/topshot/eligible" && request.method === "GET") {
    return handleEligible(request, env, url);
  }
  if ((url.pathname === "/api/topshot/cf-lowask" || url.pathname === "/api/topshot/moment-lowask") && request.method === "GET") {
    return handleCfLowAsk(request, env, url);
  }
  if (url.pathname === "/admin/sweep-sets-range" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const fromID = parseInt(url.searchParams.get("from") || "0", 10);
    const toID = parseInt(url.searchParams.get("to") || "0", 10);
    if (!fromID || !toID || toID < fromID) return Response.json({ error: "pass from= and to= setIDs" }, { status: 400 });
    const result = await runSetSweepRange(env, fromID, toID);
    return Response.json(result);
  }
  if (url.pathname === "/admin/sweep-sets" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const maxSetID = parseInt(url.searchParams.get("maxSetID") || "400", 10);
    const result = await runSetSweep(env, maxSetID);
    await rebuildEditionsSnapshot(env);
    return Response.json(result);
  }
  if (url.pathname === "/admin/build-player-index" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const result = await buildPlayerIndex(env);
    return Response.json(result);
  }
  if (url.pathname === "/admin/reset-editions" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const kv = env.TOPSHOT_KV;
    const [editionKeys, momentKeys] = await Promise.all([
      listAllKeys(kv, "edition:"),
      listAllKeys(kv, "moment:")
    ]);
    await Promise.all([...editionKeys, ...momentKeys].map((k) => kv.delete(k.name)));
    await kv.delete(EDITIONS_SNAPSHOT_KEY);
    return Response.json({ editionsCleared: editionKeys.length, momentsCleared: momentKeys.length });
  }
  if (url.pathname === "/admin/rebuild-snapshot" && request.method === "POST") {
    if (!checkAdminAuth(request, env)) return new Response("Unauthorized", { status: 401 });
    const result = await rebuildEditionsSnapshot(env);
    return Response.json(result);
  }
  if (url.pathname === "/api/topshot/sets") {
    const raw = await env.TOPSHOT_KV.get("sets:inventory");
    const inventory = raw ? JSON.parse(raw) : {};
    const tierFilter = url.searchParams.get("tier");
    // Verified tiers apply at read time, so a corrected list needs no re-sweep.
    let sets = Object.entries(inventory).map(([setID, data]) => ({ setID: parseInt(setID, 10), ...data, tier: verifiedSetLabel(setID) || data.tier, tierVerified: !!verifiedSetLabel(setID) }));
    if (tierFilter) sets = sets.filter((s) => s.tier?.toLowerCase() === tierFilter.toLowerCase());
    return Response.json({ count: sets.length, sets });
  }
  if (url.pathname === "/api/topshot/editions") {
    const hasEdgeAccess = await checkEdgeAccess(request, env);
    const snapshotRaw = await env.TOPSHOT_KV.get(EDITIONS_SNAPSHOT_KEY);
    const snapshot = snapshotRaw ? JSON.parse(snapshotRaw) : null;
    let editions = (snapshot?.editions || []).map((e) => {
      const t = verifiedTier(e.setID, e.circulation);
      return t ? { ...e, tier: t, tierVerified: true } : { ...e, tierVerified: false };
    });
    const seasonFilter = url.searchParams.get("season");
    const tierFilter = url.searchParams.get("tier");
    const leagueFilter = url.searchParams.get("league");
    const minPrice = url.searchParams.get("minPrice");
    const maxPrice = url.searchParams.get("maxPrice");
    const setFilter = url.searchParams.get("set");
    if (seasonFilter) editions = editions.filter((e) => e.nbaSeason === seasonFilter);
    if (tierFilter) {
      const tiers = tierFilter.split(",").map((t) => t.trim().toLowerCase());
      editions = editions.filter((e) => tiers.includes((e.tier || "").toLowerCase()));
    }
    if (leagueFilter) editions = editions.filter((e) => e.league?.toLowerCase() === leagueFilter.toLowerCase());
    if (minPrice) {
      const min = parseFloat(minPrice);
      editions = editions.filter((e) => e.lowAsk == null || e.lowAsk >= min);
    }
    if (maxPrice) {
      const max = parseFloat(maxPrice);
      editions = editions.filter((e) => e.lowAsk == null || e.lowAsk <= max);
    }
    if (setFilter) {
      const needle = setFilter.trim().toLowerCase();
      editions = editions.filter((e) => (e.setName || "").toLowerCase().includes(needle));
    }
    const sortBy = url.searchParams.get("sort") || "lowAsk";
    if (sortBy === "discount") {
      editions = editions.filter((e) => e.discountToMarket != null).sort((a, b) => b.discountToMarket - a.discountToMarket);
    } else if (sortBy === "tomeScore") {
      editions = editions.filter((e) => e.tomeScore != null).sort((a, b) => b.tomeScore - a.tomeScore);
    } else {
      editions.sort((a, b) => (b.lowAsk || 0) - (a.lowAsk || 0));
    }
    if (!hasEdgeAccess) {
      const teaser = editions.slice(0, FREE_TEASER_LIMIT).map((e) => ({
        setName: e.setName,
        playerName: e.playerName,
        team: e.team,
        league: e.league,
        nbaSeason: e.nbaSeason,
        tier: e.tier,
        circulation: e.circulation,
        isRookieYear: e.isRookieYear,
        imageURL: e.imageURL,
        lowAsk: e.lowAsk
      }));
      return Response.json({ locked: true, count: teaser.length, editions: teaser });
    }
    return Response.json({ locked: false, count: editions.length, editions });
  }
  return new Response("tome-topshot indexer", { status: 200 });
}
