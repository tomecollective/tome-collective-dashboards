// Top Shot's public Atlas read service as a price source (Dec 2026).
// Dapper pointed us to it (ElDumbo); the Top Shot API guide gives the base,
// POST + JSON, and asks for a User-Agent naming the tool, about one request a
// second, caching, and reads only. Nothing here buys, sells, bids or lists.
//
// One crawl pages EditionService/SearchEditions (hasListings, 100 a page,
// ~148 pages for ~14,800 listed editions). The crawl runs in slices from its
// own cron so each run stays well under the subrequest limit, with a small
// overlap between slices so editions that move up the list aren't skipped.
// A finished crawl is stored at atlas:prices; the low-ask readers use it while
// it is fresh and fall back to our own Flow index otherwise.
// Prices are market data only (informational): no picking or ranking.

export const ATLAS_BASE = "https://nbatopshot.com/api/atlas/public/atlas.v1.";
export const ATLAS_UA = "tome-collective-dashboards";
export const ATLAS_PRICES_KEY = "atlas:prices";
export const ATLAS_CRAWL_KEY = "atlas:crawl";
export const ATLAS_PAGE_SIZE = 100;
export const ATLAS_OVERLAP = 10;            // re-read this many rows at each slice boundary
export const ATLAS_FRESH_MS = 3 * 3600e3;   // older than this, readers fall back to our index
export const ATLAS_STALE_CRAWL_MS = 3 * 3600e3; // an unfinished crawl older than this restarts
const ATLAS_MAX_PAGES = 400;                // safety stop for one crawl

const TIER_NAME = { COMMON: "Common", FANDOM: "Fandom", RARE: "Rare", LEGENDARY: "Legendary", ULTIMATE: "Ultimate" };

export async function atlasCall(method, body, fetchImpl = fetch) {
  const res = await fetchImpl(ATLAS_BASE + method, {
    method: "POST",
    headers: { "content-type": "application/json", "connect-protocol-version": "1", "user-agent": ATLAS_UA },
    body: JSON.stringify({ product: "nba", ...body })
  });
  if (!res.ok) throw new Error(`atlas ${method} HTTP ${res.status}`);
  return res.json();
}

// Keeps only what the readers need. Money comes in cents as strings; 0 = no listing.
export function compactAtlasEdition(e) {
  const cents = Number(e?.lowAskCents || 0);
  const md = e?.editionTemplate?.metadata || {};
  return {
    id: String(e.id),
    setID: Number(e.setId),
    playID: Number(e.editionTemplateId),
    parallel: e.parallel || "Standard",
    tier: TIER_NAME[e.tier] || null,
    playerName: md.FullName || null,
    league: md.League || null,
    setName: e.set?.name || null,
    lowAsk: cents > 0 ? Math.round(cents) / 100 : null,
    listings: e.numListed != null ? Number(e.numListed) : null
  };
}

export function searchBody(offset) {
  return { hasListings: true, limit: ATLAS_PAGE_SIZE, offset, sortByOption: "RELEASE_DATE", sortByDirection: "DESC" };
}

// One slice of the crawl. Reads the crawl state, fetches up to `pages` pages a
// second apart, and either saves progress or, when the last page is reached,
// publishes the finished crawl to atlas:prices.
export async function runAtlasSlice(env, { pages = 40, gapMs = 1000, fetchImpl = fetch, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const kv = env.TOPSHOT_KV;
  const raw = await kv.get(ATLAS_CRAWL_KEY);
  let crawl = raw ? JSON.parse(raw) : null;
  if (!crawl || !crawl.startedAt || now() - Date.parse(crawl.startedAt) > ATLAS_STALE_CRAWL_MS) {
    crawl = { startedAt: new Date(now()).toISOString(), offset: 0, pagesRead: 0, editions: {} };
  }
  let offset = crawl.offset;
  let done = false;
  let error = null;
  let fetched = 0;
  for (let i = 0; i < pages; i++) {
    if (i > 0) await sleep(gapMs);
    let json;
    try {
      json = await atlasCall("EditionService/SearchEditions", searchBody(offset), fetchImpl);
    } catch (err) {
      error = String(err).slice(0, 200);
      break;
    }
    fetched++;
    crawl.pagesRead = (crawl.pagesRead || 0) + 1;
    const eds = json?.editions || [];
    for (const e of eds) {
      const c = compactAtlasEdition(e);
      if (c.lowAsk != null && c.playerName) crawl.editions[c.id] = c;
    }
    offset += eds.length;
    if (json?.pagination?.hasMore !== true || !eds.length || crawl.pagesRead >= ATLAS_MAX_PAGES) {
      done = true;
      break;
    }
  }
  if (done) {
    const editions = Object.values(crawl.editions);
    const prices = { asOf: crawl.startedAt, finishedAt: new Date(now()).toISOString(), pagesRead: crawl.pagesRead, count: editions.length, editions };
    await kv.put(ATLAS_PRICES_KEY, JSON.stringify(prices));
    await kv.put(ATLAS_CRAWL_KEY, JSON.stringify({ startedAt: null, lastFinishedAt: prices.finishedAt, lastCount: prices.count, lastError: null }));
    return { done: true, fetched, count: prices.count, asOf: prices.asOf };
  }
  // Step back a little so rows that shift up between slices are still read.
  crawl.offset = fetched > 0 ? Math.max(0, offset - ATLAS_OVERLAP) : offset;
  crawl.lastError = error;
  crawl.lastRunAt = new Date(now()).toISOString();
  await kv.put(ATLAS_CRAWL_KEY, JSON.stringify(crawl));
  return { done: false, fetched, offset: crawl.offset, collected: Object.keys(crawl.editions).length, error };
}

// The finished crawl, if it is fresh enough to use.
export function freshAtlas(prices, now = Date.now()) {
  if (!prices || !Array.isArray(prices.editions) || !prices.finishedAt) return null;
  return now - Date.parse(prices.finishedAt) <= ATLAS_FRESH_MS ? prices : null;
}

// Rows for the low-ask readers: { playerName, league, setName, tier, lowAsk, listings }.
// Atlas tier comes straight from Top Shot; every parallel counts, because each
// is a Moment of that player at that tier.
export function atlasRows(prices) {
  return (prices?.editions || []).map((e) => ({
    playerName: e.playerName, league: e.league, setName: e.setName, tier: e.tier, lowAsk: e.lowAsk, listings: e.listings
  }));
}
