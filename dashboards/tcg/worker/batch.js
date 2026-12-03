// POST batch refresh for the Spike Report index.
//
// WHY. The universe went from 350 cards to 1,596. At one GET per card that is
// 47,880 requests a month, 95.8% of the plan, and ~133 chained Cloudflare
// invocations to stay under the per-invocation subrequest cap. Batched at 100
// cards per request it is 16 requests a day, 480 a month, and fits inside a
// single invocation. Going wide makes the refresh simpler, not harder.
//
// THE CONTRACT BELOW IS MEASURED, NOT READ OFF A DOC PAGE. Verified against the
// live API on 14 October 2026, because every assumption taken from documentation
// during this migration needed correcting: the -pokemon set-id suffix, the ten
// subset sets, the doubled card number, the rate limit, sealed product leaking
// past the name filter. What the probe established:
//
//   POST https://api.justtcg.com/v1/cards
//   headers: x-api-key, Content-Type: application/json
//   body:    a BARE ARRAY of items -- not wrapped in {cards:[...]} or {data:[...]}
//
//   item:    { cardId, condition: ["NM"], include_price_history: true,
//              priceHistoryDuration: "90d" }
//
//            priceHistoryDuration IS honoured per item: omit it and you get 6
//            points, include it and you get 89. That matters -- the 1,270 cards
//            joining the universe need a real backfill, and the base-rate
//            backtest discards any series under 40 days.
//
//   response: { data: Card[], _metadata: {...usage} }
//            NOT `usage` as the SDK README says -- it is `_metadata`.
//            No pagination object. 100 requested returned 100, in 1 HTTP call.
//
//   Card:    { id, uuid, name, game, set, variants: Variant[] }
//   Variant: { id, uuid, condition: "Near Mint", printing, language,
//              tcgplayerSkuId, price, lastUpdated, priceStatus, lastKnownPrice,
//              priceChange24hr, priceChange7d, avgPrice,
//              priceHistory: [{ p: <price>, t: <unix seconds> }] }
//
//            The history entry shape is {p, t} -- the same shape the existing
//            toHistory() already parses, so nothing downstream changes.
//
// ORDER IS NOT PROMISED. The response has no pagination and nothing guarantees
// it comes back in request order or complete. Everything here reconciles by
// card id and treats anything absent as a per-card failure, so a partial
// response degrades to "these cards kept last week's price" rather than
// silently pairing prices with the wrong cards.

export const BATCH_DEFAULTS = {
  CARDS_PER_REQUEST: 100,   // plan page cap: Free 20, Starter/Pro 100, Enterprise 200
  CONDITION: "NM",
  PRICE_HISTORY_DURATION: "90d",
};

/** Split a list into chunks of at most `size`. */
export function chunk(list, size) {
  if (!(size > 0)) throw new Error(`chunk size must be positive, got ${size}`);
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * The request body for one batch: a bare array.
 *
 * Only cards that already carry a justtcg_card_id can be batched -- the batch
 * endpoint takes ids, not names. Cards without one still need the single-card
 * name-resolution path, which is why this returns them separately rather than
 * dropping them. After seeding from the wide enumeration all 1,596 have ids,
 * so `unbatchable` should be empty; it is here so that if it ever is not, the
 * cards are visible instead of quietly skipped.
 */
export function buildBatchBody(cards, config = BATCH_DEFAULTS) {
  const items = [], batchable = [], unbatchable = [];
  for (const c of cards) {
    if (!c?.justtcg_card_id) { unbatchable.push(c); continue; }
    const item = {
      cardId: c.justtcg_card_id,
      condition: [config.CONDITION],
      include_price_history: true,
      priceHistoryDuration: config.PRICE_HISTORY_DURATION,
    };
    if (c.justtcg_variant_id) item.variantId = c.justtcg_variant_id;
    items.push(item);
    batchable.push(c);
  }
  return { items, batchable, unbatchable };
}

/** The Near Mint variant, or the first one if the condition is not offered. */
export function pickVariant(card, condition = BATCH_DEFAULTS.CONDITION) {
  if (!Array.isArray(card?.variants) || !card.variants.length) return null;
  return card.variants.find((v) => v.condition === "Near Mint" || v.condition === condition)
      || card.variants[0];
}

/**
 * {p, t} -> {date, price}. Mirrors the worker's existing toHistory so the two
 * cannot drift; kept here so this module is testable on its own.
 */
export function toHistory(priceHistory) {
  if (!Array.isArray(priceHistory)) return [];
  return priceHistory
    .filter((pt) => pt && typeof pt.t === "number" && typeof pt.p === "number")
    .map((pt) => ({ date: new Date(pt.t * 1000).toISOString().slice(0, 10), price: pt.p }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Merge incoming points over existing ones, newest value per date wins. */
export function mergeHistory(existing, incoming) {
  const byDate = new Map((existing || []).map((p) => [p.date, p.price]));
  for (const p of incoming || []) byDate.set(p.date, p.price);
  return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, price]) => ({ date, price }));
}

/**
 * Apply one batch response to the cards it was requested for.
 *
 * @param batchable the cards sent, in request order
 * @param rows      response.data
 * @returns { updated, failures } -- `updated` is positionally aligned with
 *          `batchable`, so the caller can write each back where it came from.
 *          A card the response did not mention keeps its previous price and
 *          gains a note, exactly as a failed single-card refresh does today.
 */
export function applyBatchResponse(batchable, rows, config = BATCH_DEFAULTS) {
  const byId = new Map();
  for (const r of rows || []) {
    const id = r?.id || r?.cardId;
    if (id) byId.set(id, r);
  }

  const updated = [], failures = [];
  for (const card of batchable) {
    const row = byId.get(card.justtcg_card_id);
    if (!row) {
      // Absent from the response. Keep the old price -- never zero it -- and say
      // so, so the stale filter downstream can keep it off the board.
      updated.push({ ...card, note: "refresh failed; price carried forward (not in batch response)" });
      failures.push(`${card.name}: absent from batch response`);
      continue;
    }
    const variant = pickVariant(row, config.CONDITION);
    if (!variant) {
      updated.push({ ...card, note: "refresh failed; price carried forward (no variant in response)" });
      failures.push(`${card.name}: no variant for condition ${config.CONDITION}`);
      continue;
    }
    const incoming = toHistory(variant.priceHistory);
    updated.push({
      ...card,
      price: typeof variant.price === "number" ? variant.price : card.price,
      history: mergeHistory(card.history, incoming),
      // Clear a prior failure note on a successful refresh, matching the
      // single-card path, which sets note: undefined.
      note: undefined,
    });
  }

  // Rows we did not ask for. Not an error, but a sign the id space has moved
  // under us, and the kind of thing that should never pass unremarked.
  const requested = new Set(batchable.map((c) => c.justtcg_card_id));
  const unexpected = [...byId.keys()].filter((id) => !requested.has(id));

  return { updated, failures, unexpected };
}

/** Usage block from a batch response. The field is `_metadata`, not `usage`. */
export function readUsage(json) {
  const u = json?._metadata || json?.usage || json?.meta || {};
  return {
    plan: u.apiPlan ?? null,
    monthlyLimit: u.apiRequestLimit ?? null,
    dailyLimit: u.apiDailyLimit ?? null,
    rateLimit: u.apiRateLimit ?? null,
    monthlyRemaining: u.apiRequestsRemaining ?? null,
    dailyRemaining: u.apiDailyRequestsRemaining ?? null,
  };
}

/**
 * How many HTTP requests a refresh of `cardCount` cards will cost.
 * Used by the cold-start guard and worth logging each run: a refresh that
 * suddenly costs far more than expected means the universe changed shape.
 */
export function estimateRequests(cardCount, config = BATCH_DEFAULTS) {
  const perRequest = config.CARDS_PER_REQUEST;
  const requests = Math.ceil(cardCount / perRequest);
  return { requests, perRequest, perMonth: requests * 30 };
}
