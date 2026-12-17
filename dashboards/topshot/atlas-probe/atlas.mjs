// Read-only calls to Top Shot's public Atlas read service (no key, no cookie).
// Base and rules from Top Shot's public read guide: POST JSON, "product":"nba" in every body,
// a User-Agent naming the tool, about 1 request per second. Reads only.
export const BASE = "https://nbatopshot.com/api/atlas/public/atlas.v1.";
export const UA = "tome-collective-dashboards";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function atlas(method, body) {
  const t0 = Date.now();
  const r = await fetch(BASE + method, {
    method: "POST",
    headers: { "content-type": "application/json", "connect-protocol-version": "1", "user-agent": UA },
    body: JSON.stringify({ product: "nba", ...body }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: r.status, ms: Date.now() - t0, bytes: text.length, json, text: json ? undefined : text.slice(0, 300) };
}

const cents = (v) => (v == null || v === "" || Number(v) === 0 ? null : Number(v) / 100);
// Keep only what a price table needs; each raw edition is ~6 KB of box-score text.
export function project(e) {
  const m = e.editionTemplate?.metadata || {};
  return {
    id: e.id, setId: e.setId, playId: e.editionTemplateId, seriesId: e.seriesId,
    parallel: e.parallel || "Standard", tier: e.tier, player: m.FullName || e.editionTemplate?.name || null,
    league: m.League || null, set: e.set?.name || null,
    lowAsk: cents(e.lowAskCents), avgSale: cents(e.averageSalePriceCents), numListed: Number(e.numListed || 0),
  };
}

// Every edition with at least one listing, 100 per page, newest first, one page per second.
export async function crawlListed({ maxPages = 400, gapMs = 1000, onPage } = {}) {
  const out = new Map();
  let offset = 0, pages = 0, dupes = 0, total = null, errors = [];
  for (; pages < maxPages; pages++) {
    const r = await atlas("EditionService/SearchEditions", { hasListings: true, limit: 100, offset, sortByOption: "RELEASE_DATE", sortByDirection: "DESC" });
    if (r.status !== 200 || !r.json) { errors.push({ offset, status: r.status, text: r.text }); if (errors.length > 3) break; await sleep(3000); continue; }
    total ??= Number(r.json.pagination?.totalCount ?? NaN);
    for (const e of r.json.editions || []) { if (out.has(e.id)) dupes++; out.set(e.id, project(e)); }
    onPage?.(pages + 1, out.size, total);
    if (r.json.pagination?.hasMore !== true || !(r.json.editions || []).length) { pages++; break; }
    offset += 100;
    await sleep(gapMs);
  }
  return { editions: [...out.values()], pages, dupes, totalCount: total, errors };
}
