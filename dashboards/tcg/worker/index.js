// Tome Vault: Pokemon Chase Modern EN 50 -- live JustTCG-backed worker
//
// Two entry points:
//   - fetch(): serves GET /api/chase-index from KV (fast path), falling back
//     to the bundled seed JSON if KV hasn't been populated yet (first deploy,
//     or before the first scheduled run has completed). The fallback payload
//     is flagged as STALE in its `note` field so a cold start is obvious in
//     the API response itself, not just silently serving old numbers.
//   - scheduled(): runs on the Cron Trigger defined in wrangler.toml. Kicks
//     off processBatch(), which works through the ~295 cards in small
//     batches (see BATCH_SIZE below) to stay under Cloudflare's per-
//     invocation subrequest limit, chaining itself batch by batch until
//     every card is refreshed, then recomputes the shortlist/gold index
//     using the same rules the 2026-08-14 manual pass used and writes the
//     result to KV.
//   - POST /api/refresh: manually kicks off the same batched run on demand,
//     without waiting for the cron -- same pattern the healthcheck worker's
//     README documents for testing its own scheduled handler. Requires the
//     X-Admin-Token header (== the TCG_ADMIN_TOKEN secret); without it the
//     route answers 401 so strangers can't burn JustTCG quota. One POST
//     starts the chain; it finishes itself over several batches a few
//     seconds apart. Add ?resume=1 to continue an in-progress run instead of
//     restarting from card 0 (this is what the worker passes to itself).
//
// Why this fixes the Aug 15-18 gap: JustTCG retains real daily NM prices
// server-side (up to 180 days on paid plans). Requesting
// priceHistoryDuration=90d pulls back real, verified prices for every day in
// that window in a single call -- so even a multi-day gap in when this cron
// actually ran gets backfilled with real data next time it *does* run,
// instead of leaving a permanent hole in the chart the way the static seed
// file did.
//
// Verified against JustTCG's public docs/blog posts as of 2026-08-19
// (https://justtcg.com/docs, the justtcg-js README, and the "New Payload
// Controls" / "Unlocking 180-Day Price History" posts on their blog):
//   - auth header is `x-api-key`, not Bearer (the old TODO comment in this
//     file had this wrong)
//   - search is GET /v1/cards?q=<name>&set=<set>&game=pokemon
//   - price history request: include_price_history=true&priceHistoryDuration=
//     7d|30d|90d|180d
//   - each priceHistory point is {t: <epoch seconds>, p: <price>} -- NOT
//     {date, price}, hence the toHistory() conversion below
//   - condition is filterable via condition=NM / "Near Mint"
// What ISN'T independently confirmed: the exact top-level response envelope
// (whether matches come back under a `data` array or as a bare array) and
// the definitive shape of the batch POST endpoint (docs mention "POST batch,
// <=200 cards" but don't show its payload). This file defends against both
// envelope shapes it's plausible for GET to use, but you should fire one
// real request (curl or /api/refresh with just a couple of cards) and eyeball
// the response before trusting this at scale -- see DEPLOY.md.
//
// The batch POST endpoint would cut ~250 requests/run down to ~2, which
// matters once you're paying for API calls per card per day -- worth wiring
// in once its payload shape is confirmed against a real response, but not
// guessed at here.

import chaseIndexData from "../data/chase-50-modern-seed.json";
import {
  INDEX_DEFAULTS, selectConstituents, buildIndexSeries, reconstitutionSchedule,
  cleanHistory, repriceStats,
} from "../../shared/index-math.js";
import { healthMetrics, ageGradientVerdict, breadthSeries } from "../../shared/health.js";

const JUSTTCG_BASE = "https://api.justtcg.com/v1/cards";
const GAME = "pokemon";
const CONDITION = "NM"; // Near Mint -- matches what this index has always tracked
const PRICE_HISTORY_DURATION = "90d"; // wide enough to backfill a multi-day outage
const SET_ELIGIBILITY_DAYS = 90; // must match index.html's SET_ELIGIBILITY_DAYS
const MAX_GOLD_PER_SET = 3; // must match index.html's MAX_GOLD_PER_SET
const TOP_N = 50;

const CACHE_KEY_LATEST = "latest";
const RESOLVE_PREFIX = "resolved:"; // resolved:<name>|<set_name> -> {cardId, variantId}
const KEY_PROGRESS = "refresh:progress"; // in-flight batch state between chained invocations

// Cloudflare Workers cap outbound requests (fetch calls AND KV operations
// both count) at 50 per single invocation on the Free plan (1000 on Workers
// Paid). Each card can use up to 3 of those (a KV read to check the resolved-
// id cache, a JustTCG search if not cached, a JustTCG price fetch) -- so
// refreshing ~295 cards in one invocation blows past 50 well before finishing
// and everything after that point silently keeps its last known price. This
// worker instead processes BATCH_SIZE cards per invocation, saves progress to
// KV, and fires the next batch as a brand-new invocation (its own fresh
// subrequest budget) via a self-fetch -- so the whole run completes across
// several chained invocations instead of exceeding the limit in one.
const BATCH_SIZE = 12;

// If more than this fraction of cards fail to refresh in a run (e.g. the
// JustTCG API key is rejected, or the API is down), the run's result is
// mostly-empty/placeholder data, not a real daily update. Publishing it
// anyway would stamp today's date on the index and overwrite the accumulated
// price history with the failed run's near-empty state -- worse than just
// leaving yesterday's good data live for one more day. See freshProgress()
// and the publish gate at the end of processBatch().
const MAX_FAILURE_RATE_TO_PUBLISH = 0.5;

// Second cron entry in wrangler.toml: the publish step runs here, in a
// fresh invocation, instead of at the tail of the refresh chain. Must match
// wrangler.toml exactly (Cloudflare passes the matching string in event.cron).
// ---- How a daily run is driven (since 2026-10-12) ----
// One cron fires every minute during the 10:00 UTC hour (wrangler.toml:
// "* 10 * * *"). Each tick is an independent, fresh invocation that does ONE
// slice of cards and returns; the tick that finishes the last slice publishes
// right there. There is no self-chaining any more.
//
// History, so nobody reintroduces the chain: the previous design ran all ~30
// slices as nested SELF.fetch() calls under the first invocation's
// waitUntil(). Cloudflare caps how long that tree may live: from 2026-10-02
// the tail invocation's KV writes failed with "500", and after the move to
// 10:00 UTC (slower JustTCG responses, ~41 s per slice) the runtime logged
// "waitUntil() tasks did not complete within the allowed time ... and have
// been cancelled" around slice 24, so the run never finished and the 10:20
// publish cron, finding it unfinished, resumed it as another chain -- which
// again could not publish. The dashboard sat on Oct 8 data for four days.
// Independent cron ticks have no shared lifetime, so none of that applies.
const RUN_WINDOW_UTC_HOUR = 10; // must match the hour in wrangler.toml's cron
// A tick skips its slice if another tick is mid-slice (JustTCG slow day).
const SLICE_LOCK_MS = 55 * 1000;
const KEY_LAST_STATUS = "refresh:last_status"; // small always-written diagnostic record, see processBatch()

function resolveKey(name, setName) {
  return `${RESOLVE_PREFIX}${name}|${setName}`;
}

// KV writes occasionally fail on Cloudflare's side ("KV PUT failed: 500").
// From 2026-10-02 to 10-04 the final publish write did exactly that three
// days running, after all 345 cards had refreshed cleanly -- and because the
// throw happened before refresh:last_status was written, /api/refresh-status
// kept reporting the Oct 1 success. Retry transient failures with backoff,
// and let the caller record the failure visibly if every attempt fails.
const KV_PUT_RETRIES = 4;

async function kvPutWithRetry(kv, key, value) {
  let lastErr;
  for (let attempt = 0; attempt <= KV_PUT_RETRIES; attempt++) {
    try {
      await kv.put(key, value);
      return attempt;
    } catch (err) {
      lastErr = err;
      if (attempt < KV_PUT_RETRIES) await sleep(500 * 2 ** attempt); // 0.5s, 1s, 2s, 4s
    }
  }
  throw lastErr;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// JustTCG rate-limits requests (429 "Rate limit exceeded"). A batch of 12
// sequential calls with no spacing was enough to trip it partway through a
// run, after which every remaining card in that run kept failing too since
// nothing backed off. This adds a fixed pause before every call, plus a
// retry-with-backoff specifically for 429s (transient by nature -- the
// request itself is fine, it just needs to wait its turn).
const REQUEST_DELAY_MS = 350;
const MAX_429_RETRIES = 3;

async function justtcgFetch(env, params) {
  const url = `${JUSTTCG_BASE}?${new URLSearchParams(params).toString()}`;
  for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
    await sleep(REQUEST_DELAY_MS);
    const res = await fetch(url, {
      headers: { "x-api-key": env.JUSTTCG_API_KEY },
    });
    if (res.status === 429) {
      if (attempt === MAX_429_RETRIES) {
        const body = await res.text().catch(() => "");
        throw new Error(`JustTCG 429 (gave up after ${MAX_429_RETRIES} retries) for ${url}: ${body.slice(0, 300)}`);
      }
      await sleep(REQUEST_DELAY_MS * 2 ** attempt * 4); // 1.4s, 2.8s, 5.6s
      continue;
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`JustTCG ${res.status} for ${url}: ${body.slice(0, 300)}`);
    }
    return res.json();
  }
}

function firstMatch(data) {
  if (Array.isArray(data)) return data[0] || null;
  if (Array.isArray(data?.data)) return data.data[0] || null;
  return data || null;
}

function matchList(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  return [];
}

function normalizeSetName(s) {
  return (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Our seed data's collector number is embedded in the card name, e.g.
// "M Charizard EX (X) (Secret) - 108/106" -> "108/106". Some entries have a
// second trailing "- 108/106" too (copy/paste artifact in the seed file);
// this grabs the LAST NNN/NNN-shaped token in the string either way.
function extractNumber(name) {
  const matches = [...name.matchAll(/(\d{1,4}\/\d{1,4})/g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

// Resolve a card's JustTCG identity once, then cache it in KV so day-to-day
// refreshes don't re-search. Manual override: if the seed data carries a
// `justtcg_card_id` (optionally `justtcg_variant_id`), trust it directly
// instead of fuzzy name/set search -- use this for any card the search picks
// wrong. Alt-art / secret-rare / alternate-full-art printings are exactly
// the cases a text search is likely to confuse with the "plain" version of
// the same card, so spot-check the first refresh against real market prices
// before assuming every match is correct.
//
// IMPORTANT: this does NOT pass JustTCG's `set` query param. Testing showed
// it expects an internal slug (e.g. "arceus-pokemon") that has no
// predictable relationship to the human-readable set names this project
// uses (JustTCG calls our "Flashfire" set "XY - Flashfire", for example) --
// passing our set name as that filter silently matched zero cards for
// almost every set. Instead this searches by name only and filters/ranks
// the results in-process against our own set_name and collector number.
async function resolveCardId(env, card, setName) {
  if (card.justtcg_card_id) {
    return { cardId: card.justtcg_card_id, variantId: card.justtcg_variant_id || null };
  }
  const cacheKey = resolveKey(card.name, setName);
  if (env.CHASE_INDEX_KV) {
    const cached = await env.CHASE_INDEX_KV.get(cacheKey, "json");
    if (cached) return cached;
  }
  const searchName = card.name.split(" - ")[0].trim(); // strip trailing "- NNN/NNN" collector numbers
  const wantedNumber = extractNumber(card.name);
  const wantedSet = normalizeSetName(setName);

  const data = await justtcgFetch(env, { q: searchName, game: GAME, limit: "25" });
  const results = matchList(data);

  let candidates = results.filter((r) => {
    const rs = normalizeSetName(r.set_name);
    return rs && (rs.includes(wantedSet) || wantedSet.includes(rs));
  });
  if (wantedNumber) {
    const withNumber = candidates.filter((r) => (r.number || "").replace(/\s/g, "") === wantedNumber);
    if (withNumber.length) candidates = withNumber;
  }
  // If set-name matching found nothing (an even less predictable JustTCG
  // naming quirk than the ones already seen), fall back to matching on
  // collector number alone across ALL results for this name -- still a real
  // signal, just a weaker one.
  if (!candidates.length && wantedNumber) {
    candidates = results.filter((r) => (r.number || "").replace(/\s/g, "") === wantedNumber);
  }

  const match = candidates[0] || null;
  if (!match) return null;
  const resolved = { cardId: match.id || match.cardId, variantId: null };
  if (env.CHASE_INDEX_KV) {
    await env.CHASE_INDEX_KV.put(cacheKey, JSON.stringify(resolved));
  }
  return resolved;
}

function toHistory(priceHistory) {
  if (!Array.isArray(priceHistory)) return [];
  return priceHistory
    .filter((point) => point && typeof point.t === "number" && typeof point.p === "number")
    .map((point) => ({
      date: new Date(point.t * 1000).toISOString().slice(0, 10),
      price: point.p,
    }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Merge new points into existing history by date, so a re-run never loses a
// day that's already been captured, and a day that gets corrected upstream
// (JustTCG revises a price) picks up the newer value.
// Pad a card's history from its last recorded day through today with its last
// known price. Used only when a refresh fails; the next successful refresh
// overwrites the padded days via mergeHistory (incoming wins per date).
function carryForward(card) {
  const history = (card.history || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!history.length) return card;
  const last = history[history.length - 1];
  const price = typeof card.price === "number" ? card.price : last.price;
  const today = new Date().toISOString().slice(0, 10);
  const out = history.slice();
  for (let d = new Date(last.date + "T00:00:00Z"); ; ) {
    d = new Date(d.getTime() + 86400000);
    const date = d.toISOString().slice(0, 10);
    if (date > today) break;
    out.push({ date, price, carried: true });
  }
  return { ...card, history: out, note: card.note || "refresh failed; price carried forward" };
}

function mergeHistory(existing, incoming) {
  const byDate = new Map((existing || []).map((p) => [p.date, p.price]));
  for (const p of incoming) byDate.set(p.date, p.price);
  return [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, price]) => ({ date, price }));
}

async function refreshCard(env, card, setName) {
  const resolved = await resolveCardId(env, card, setName);
  if (!resolved) {
    return { ...card, note: card.note || "JustTCG match not found -- add justtcg_card_id override" };
  }
  const params = {
    cardId: resolved.cardId,
    condition: CONDITION,
    include_price_history: "true",
    priceHistoryDuration: PRICE_HISTORY_DURATION,
  };
  if (resolved.variantId) params.variantId = resolved.variantId;

  const data = await justtcgFetch(env, params);
  const cardData = firstMatch(data);
  if (!cardData) return { ...card, note: "JustTCG returned no data for resolved cardId" };

  const variant = Array.isArray(cardData.variants)
    ? cardData.variants.find((v) => v.condition === "Near Mint" || v.condition === CONDITION) || cardData.variants[0]
    : cardData;
  if (!variant) return card;

  const incomingHistory = toHistory(variant.priceHistory);
  return {
    ...card,
    price: typeof variant.price === "number" ? variant.price : card.price,
    history: mergeHistory(card.history, incomingHistory),
    note: undefined,
  };
}

function isEligible(set, computeDate) {
  const release = new Date(set.release_date);
  const days = (computeDate - release) / (1000 * 60 * 60 * 24);
  return days > SET_ELIGIBILITY_DAYS;
}

// Recompute shortlist (top 3 of 5 by price, per set) and the final gold-50
// (top 50 by price across all eligible sets' shortlists, capped at
// MAX_GOLD_PER_SET per set) -- the same rule the 2026-08-14 manual note
// described. Mutates `sets` in place and returns it.
// Index construction lives in index-math.js. The constants above stay the
// source of truth for size and the per-set cap; the screens, the trim, the
// banding and the reconstitution cadence come from INDEX_DEFAULTS.
const INDEX_CONFIG = {
  ...INDEX_DEFAULTS,
  CONSTITUENTS: TOP_N,
  MAX_PER_SET: MAX_GOLD_PER_SET,
};

// Where the chain starts, so the left edge of the published chart does not
// move: 32,642 is what the old price sum printed on 2026-05-26, the first day
// of the series. Everything after it is restated by the new maths, which is the
// intent -- the old levels carried the artifacts documented in index-math.js.
const INDEX_BASE_LEVEL = 32642;

// sets[] -> the flat {key, set_name, era, release_date, history, eligible}
// shape index-math.js and health.js both work on.
//
// `key` must stay stable across runs: reconstitution and banding compare
// membership by it, so a key that changed when a card was renamed would read as
// one card leaving and another joining.
//
// `eligible` is a PREDICATE, not a flag. The ninety-day gate depends on the
// date being asked about, and a backfilled series reconstitutes at dates months
// in the past -- a static flag would admit 30th Celebration to a May roster.
function indexCards(sets) {
  const out = [];
  for (const set of sets || []) {
    for (const c of set.top_5 || []) {
      out.push({
        key: `${set.set_name}||${c.name}`,
        set_name: set.set_name,
        era: set.era,
        release_date: set.release_date,
        history: c.history || [],
        eligible: (asOf) => isEligible(set, new Date(asOf)),
        card: c,
      });
    }
  }
  return out;
}

/** Every date any tracked card has a price for, ascending. */
function trackedDates(cards) {
  return [...new Set(cards.flatMap((c) => cleanHistory(c.history).map((p) => p.date)))].sort();
}

/**
 * Recompute `shortlisted` and `in_index`. Mutates `sets` in place.
 *
 * Membership is no longer "the fifty most expensive cards today". It comes from
 * selectConstituents: eligible, priced, LIQUID (at least MIN_REPRICES_30D price
 * changes in thirty days), capped per set, ranked by price, and banded against
 * the previous roster so cards near the cut do not thrash in and out.
 *
 * The liquidity screen is the one that matters most. The index's largest
 * holding repriced about four times a month and was single-handedly responsible
 * for every anomaly on the published chart; the screen excludes that class of
 * card by general rule rather than by naming it.
 *
 * The schedule is derived deterministically from the full price history on
 * every run, so there is no membership state to persist and no way for a stored
 * roster to drift from what the data says.
 */
function recomputeIndex(sets, computeDateStr) {
  for (const set of sets) {
    for (const c of set.top_5) {
      c.shortlisted = false;
      c.in_index = false;
    }
    // The shortlist is unchanged -- top 3 of the set's five by price. It drives
    // the candidate-pool table in the dashboard, not the index.
    [...set.top_5]
      .filter((c) => typeof c.price === "number")
      .sort((a, b) => b.price - a.price)
      .slice(0, 3)
      .forEach((c) => (c.shortlisted = true));
  }

  const cards = indexCards(sets);
  const dates = trackedDates(cards);
  if (!dates.length) return sets;

  // Reconstitute up to the run date, not to the end of the data.
  const upto = dates.filter((d) => d <= computeDateStr);
  const { membershipFor } = reconstitutionSchedule(cards, upto.length ? upto : dates, INDEX_CONFIG);
  const members = new Set(membershipFor(computeDateStr));
  for (const c of cards) if (members.has(c.key)) c.card.in_index = true;
  return sets;
}

// Flat list of {si, ci, setName} pointers into a `sets` array, one per card
// that actually has real data to refresh (skips placeholder "needs research"
// rows). Order is stable across calls since it's derived from the same
// bundled seed structure every time.
function flattenRefs(sets) {
  const refs = [];
  sets.forEach((set, si) => {
    set.top_5.forEach((card, ci) => {
      if (card.price !== null && card.note !== "needs research") {
        refs.push({ si, ci, setName: set.set_name });
      }
    });
  });
  return refs;
}

// Starting point for a brand-new run's working data. Prefers the last
// SUCCESSFULLY PUBLISHED payload in KV -- so a card that fails to refresh
// today keeps yesterday's real price/history instead of being reset to the
// bundled seed's static placeholder (price stub, empty history). Only falls
// back to the raw seed if KV has never been populated yet (first deploy).
async function freshProgress(env) {
  const today = new Date().toISOString().slice(0, 10);
  if (env.CHASE_INDEX_KV) {
    const publishedRaw = await env.CHASE_INDEX_KV.get(CACHE_KEY_LATEST);
    if (publishedRaw) {
      try {
        const published = JSON.parse(publishedRaw);
        if (Array.isArray(published.sets)) {
          return { today, sets: published.sets, offset: 0, failures: [] };
        }
      } catch {
        // fall through to seed below -- malformed KV value shouldn't crash the run
      }
    }
  }
  return {
    today,
    // Deep clone so this run's edits don't mutate the imported seed module
    // (which stays shared across invocations in the same isolate).
    sets: JSON.parse(JSON.stringify(chaseIndexData.sets)),
    offset: 0,
    failures: [],
  };
}

// -- Subscriber gate for GET /api/chase-index --------------------------------
// The full payload (all 50 holdings with 90-day histories + the whole
// candidate pool) is the product. Without a valid X-Tome-Key (or ?key=)
// matching one of the comma-separated TOME_SUBSCRIBER_KEYS values, the route
// serves a teaser: index value series, top 10 holdings with an 8-day history
// tail, no candidate pool. Admin token also unlocks the full payload. Unset
// secret => everyone gets the teaser (fails closed on the paid part).
const TEASER_TOP_N = 10;
const TEASER_HISTORY_DAYS = 8;

function subscriberKeys(env) {
  return String(env.TOME_SUBSCRIBER_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
}


// -- Subscription-id gate (Beehiiv subscription via tome-proxy) ------------------
// The Dashboards post fills {{api_subscription_id}} into each subscriber's Open
// button, so the page can present X-Tome-Sub: sub_<uuid> (or ?sid=). This Worker
// asks tome-proxy over the AUTH service binding (wrangler.toml [[services]])
// whether that subscription is active on a tier that includes this product;
// tome-proxy owns the Beehiiv lookup, KV cache, and webhook invalidation. The
// call is authenticated by the shared TOME_INTERNAL_TOKEN secret. Absent
// binding or token = the sid path is simply not checked (shared key still works).
const AUTH_PRODUCT = "vault";
function presentedSubId(request, url) {
  return (request.headers.get("X-Tome-Sub") || url.searchParams.get("sid") || "").trim();
}
async function subscriptionCheck(request, url, env) {
  const sid = presentedSubId(request, url);
  if (!sid || !env.AUTH || !env.TOME_INTERNAL_TOKEN) return { checked: false, allowed: false, reason: null };
  try {
    const res = await env.AUTH.fetch(new Request(
      "https://tome-proxy/auth/subscription?sid=" + encodeURIComponent(sid) + "&need=" + AUTH_PRODUCT,
      { headers: { "X-Tome-Internal": env.TOME_INTERNAL_TOKEN } }
    ));
    if (res.status === 503) return { checked: true, allowed: false, reason: "retry" };
    if (!res.ok) return { checked: true, allowed: false, reason: "unknown" };
    const body = await res.json();
    return { checked: true, allowed: Boolean(body && body.allowed), reason: (body && body.reason) || null };
  } catch (e) {
    return { checked: true, allowed: false, reason: "retry" };
  }
}

async function isSubscriber(request, url, env) {
  if (checkAdminToken(request, env)) return true;
  const keys = subscriberKeys(env);
  const presented = request.headers.get("X-Tome-Key") || url.searchParams.get("key") || "";
  if (keys.length > 0 && secretInList(presented, keys)) return true;
  const sub = await subscriptionCheck(request, url, env);
  return sub.allowed;
}

// Per-run health of the 50 index holdings, published in refresh:last_status so
// /api/refresh-status (and the healthcheck Worker, which reads it on its own
// cron and posts to Discord) flags roster problems the day they appear:
//   unresolved     -- in-index cards with no JustTCG id or no price history.
//                     Two Pikachu ex printings sat like this from the Nov 2026
//                     review until Nov 20; one such card blanks the index chart.
//   staleHoldings  -- in-index cards whose newest price point is more than
//                     STALE_HOLDING_DAYS behind the run date (no sales, or a
//                     wrong id that resolves to a dead listing).
//   indexSeriesLastDate -- last date the carry-forward index series reaches;
//                     should equal ranAt after a healthy run.
const STALE_HOLDING_DAYS = 7;

function holdingsHealth(sets, runDate) {
  const unresolved = [];
  const staleHoldings = [];
  const holdings = [];
  for (const set of sets || []) {
    for (const c of set.top_5 || []) {
      if (!c.in_index) continue;
      holdings.push(c);
      const hist = (c.history || []).filter((p) => typeof p.price === "number");
      if (!hist.length) {
        unresolved.push(`${c.name} (${set.set_name})${c.justtcg_card_id ? "" : " -- no justtcg_card_id"}`);
        continue;
      }
      const last = hist.map((p) => p.date).sort().slice(-1)[0];
      const ageDays = Math.round((Date.parse(runDate + "T00:00:00Z") - Date.parse(last + "T00:00:00Z")) / 86400000);
      if (ageDays > STALE_HOLDING_DAYS) staleHoldings.push(`${c.name} (${set.set_name}): last point ${last}, ${ageDays}d`);
    }
  }
  const series = buildTeaser({ sets }).indexHistory;
  return {
    holdings: holdings.length,
    unresolved,
    staleHoldings,
    indexSeriesLastDate: series.length ? series[series.length - 1].date : null,
  };
}

function buildTeaser(payload) {
  // INDEX VALUE SERIES. See index-math.js for the full argument; the short
  // version is that this used to be the sum of fifty card prices, and a sum is
  // the wrong instrument for the question the index is asked. It made the most
  // expensive card the loudest voice (one holding was 13% of the level), it
  // turned thin listing quotes into market moves, and it moved the level
  // whenever a card entered or left because there was no divisor.
  //
  // It is now chain-linked, equal-weighted and trimmed: each day's move is the
  // trimmed mean of the returns of cards held on BOTH that day and the one
  // before. Cards entering contribute nothing on their first day, which is what
  // makes turnover free.
  //
  // `total` is kept as an alias of `level` so the existing front end keeps
  // rendering while it is rebuilt. Drop it once nothing reads `total`.
  const cards = indexCards(payload.sets);
  const seriesDates = trackedDates(cards);
  let indexHistory = [];
  let reconstitutions = [];
  // Breadth, aligned to the same dates as the level. The two together are the
  // chart worth looking at: a level holding up while breadth rots is a market
  // being carried by a handful of names, which is exactly what this index was
  // doing all autumn without anyone being able to see it.
  let breadthHistory = [];
  // Holdings are derived from the SAME schedule that draws the chart rather
  // than from the stored `in_index` flag. The flag is written during a refresh
  // and can disagree with what the data now says -- a teaser served from a KV
  // payload written before a reconstitution would list last quarter's roster
  // under this quarter's line. Deriving both from one call makes that
  // impossible. `in_index` survives for the candidate-pool table only.
  let members = new Set();
  if (seriesDates.length) {
    const schedule = reconstitutionSchedule(cards, seriesDates, INDEX_CONFIG);
    members = new Set(schedule.membershipFor(seriesDates[seriesDates.length - 1]));
    reconstitutions = schedule.points.map((p) => ({
      date: p.date,
      members: p.members.length,
      added: p.added.length,
      removed: p.removed.length,
      screenedIlliquid: p.rejected.illiquid.length,
      // Published because a reader deserves to see what the index refused and
      // why, not just what it kept. This is also the fastest way to notice the
      // pool rotting: a jump in `screenedStale` means cards are going dark.
      screenedStale: p.rejected.stale.length,
      screenedNoData: p.rejected.noData.length,
      screenedIneligible: p.rejected.ineligible.length,
    }));
    // The series starts at the first reconstitution, not at the first price:
    // before that there is no roster, and a level computed over "every card we
    // happen to have" is not this index.
    const built = buildIndexSeries(cards, {
      dates: seriesDates.filter((d) => d >= schedule.startDate),
      membershipFor: schedule.membershipFor,
      baseLevel: INDEX_BASE_LEVEL,
    }, INDEX_CONFIG);
    indexHistory = built.series.map((s) => ({ ...s, total: s.level }));
    breadthHistory = breadthSeries(cards, seriesDates.filter((d) => d >= schedule.startDate));
  }

  // MARKET HEALTH. Computed over every tracked card, not just the fifty in the
  // index, and deliberately NOT gated on set age: the under-one-year bucket is
  // the most informative row in the table, because that is where a supply story
  // shows up first. A level alone cannot say how widespread a move is.
  const asOf = seriesDates.length ? seriesDates[seriesDates.length - 1] : null;
  const health = asOf ? healthMetrics(cards, asOf) : null;
  const ageGradient = health ? ageGradientVerdict(health.by_age) : null;

  const holdings = cards
    .filter((c) => members.has(c.key))
    .map((c) => ({ ...c.card, set_name: c.set_name, era: c.era, release_date: c.release_date }));
  const seriesExcludes = holdings
    .filter((c) => !(c.history || []).some((pt) => typeof pt.price === "number"))
    .map((c) => c.name);

  const top = holdings
    .filter((c) => typeof c.price === "number")
    .sort((a, b) => b.price - a.price)
    .slice(0, TEASER_TOP_N)
    .map((c) => {
      // Liquidity travels with the holding. A reader looking at a $4,800 card
      // deserves to know its price moved on a quarter of the last thirty days,
      // because that is the difference between a market price and a listing.
      const stats = asOf ? repriceStats(c.history, asOf) : { changes: null, rate: null };
      return {
        name: c.name,
        set_name: c.set_name,
        rarity: c.rarity,
        price: c.price,
        reprices30d: stats.changes,
        repriceRate: stats.rate === null ? null : Math.round(stats.rate * 100) / 100,
        history: (c.history || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-TEASER_HISTORY_DAYS),
      };
    });
  return {
    index_name: payload.index_name,
    last_updated: payload.last_updated,
    note: payload.note,
    teaser: true,
    holdingsCount: holdings.length,
    setsCount: (payload.sets || []).length,
    indexHistory,
    indexBasis: {
      method: "chain-linked equal-weighted trimmed-mean returns",
      baseLevel: INDEX_BASE_LEVEL,
      baseDate: seriesDates[0] || null,
      trimFraction: INDEX_CONFIG.TRIM_FRACTION,
      minReprices30d: INDEX_CONFIG.MIN_REPRICES_30D,
      maxPerSet: INDEX_CONFIG.MAX_PER_SET,
      constituents: INDEX_CONFIG.CONSTITUENTS,
    },
    reconstitutions,
    health,
    breadthHistory,
    ageGradient,
    seriesExcludes,
    topHoldings: top,
    sets: [],
    lockedNote: `Showing the index value and the top ${TEASER_TOP_N} of ${holdings.length} holdings. The full holdings table, per-card 90-day price history and the ${(payload.sets || []).length}-set candidate pool are for Tome Vault subscribers.`,
  };
}

async function rateLimited(request, env, corsHeaders) {
  if (!env.PUBLIC_RATE_LIMITER) return null;
  try {
    const { success } = await env.PUBLIC_RATE_LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "unknown" });
    if (!success) return new Response(JSON.stringify({ error: "Too many requests -- slow down." }), { status: 429, headers: corsHeaders });
  } catch (err) {
    console.error("rate limiter error (allowing request):", err.message);
  }
  return null;
}

// -- Admin auth for POST /api/refresh -----------------------------------------
// Runs are driven by the cron (scheduled(), no HTTP) or by an admin presenting
// X-Admin-Token == TCG_ADMIN_TOKEN on POST /api/refresh (start) and
// POST /api/refresh?resume=1 (next slice).
// -- Constant-time secret comparison --------------------------------------------
// Plain `===` short-circuits on the first differing byte, which leaks how many
// leading characters of a guess match. Both branches below are constant-time:
// crypto.subtle.timingSafeEqual (Workers runtime) when available, otherwise a
// data-independent XOR fold over every byte. Length mismatches are handled by
// comparing the guess against itself so the work done is the same either way.
const __enc = new TextEncoder();
function secretEquals(presented, expected) {
  if (typeof presented !== "string" || typeof expected !== "string" || !expected) return false;
  const a = __enc.encode(presented);
  const b = __enc.encode(expected);
  const sameLength = a.length === b.length;
  const cmp = sameLength ? b : a; // always run a full comparison of a.length bytes
  let equal;
  if (globalThis.crypto?.subtle?.timingSafeEqual) {
    equal = crypto.subtle.timingSafeEqual(a, cmp);
  } else {
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ cmp[i];
    equal = diff === 0;
  }
  return sameLength && equal;
}

// True when `presented` equals ANY of `candidates`. Every candidate is
// compared (no early exit), so the timing doesn't reveal which one matched.
function secretInList(presented, candidates) {
  let found = false;
  for (const c of candidates) found = secretEquals(presented, c) || found;
  return found;
}

function checkAdminToken(request, env) {
  const token = request.headers.get("X-Admin-Token") || "";
  return secretEquals(token, env.TCG_ADMIN_TOKEN || "");
}


// Processes one BATCH_SIZE-sized slice of cards, then either chains itself
// to the next batch (fire-and-forget, via ctx.waitUntil so it doesn't block
// this invocation's response) or, once every card has been visited,
// recomputes the index and publishes the final payload to KV.
async function processBatch(env, resume) {
  let progress = resume ? await env.CHASE_INDEX_KV.get(KEY_PROGRESS, "json") : null;
  if (!progress) progress = await freshProgress(env);

  const refs = flattenRefs(progress.sets);
  const total = refs.length;
  const slice = refs.slice(progress.offset, progress.offset + BATCH_SIZE);

  // Overlap guard: cron ticks are a minute apart and a slice normally takes
  // 25-45 s, but a slow JustTCG day could push one past the next tick. Two
  // ticks working the same slice would double-spend quota and race on KV.
  const now = Date.now();
  if (slice.length && progress.lockUntil && progress.lockUntil > now) {
    return { done: false, progress: `${progress.offset}/${total}`, skipped: true, message: "another tick is mid-slice; try again next tick" };
  }
  if (slice.length) {
    progress.lockUntil = now + SLICE_LOCK_MS;
    await kvPutWithRetry(env.CHASE_INDEX_KV, KEY_PROGRESS, JSON.stringify(progress));
  }

  for (const ref of slice) {
    const set = progress.sets[ref.si];
    const card = set.top_5[ref.ci];
    try {
      set.top_5[ref.ci] = await refreshCard(env, card, ref.setName);
    } catch (err) {
      progress.failures.push(`${card.name} (${ref.setName}): ${err.message}`);
      // Carry the last known price forward so the index value series stays
      // computable. indexHistory only includes a date once every holding has a
      // point there; before 2026-10-09 a single JustTCG 503 left the newest
      // days with 49 of 50 points and the published index silently lagged by
      // a day or two (last_updated said Oct 8, the series ended Oct 6).
      set.top_5[ref.ci] = carryForward(card);
    }
  }
  progress.offset += slice.length;

  if (progress.offset < total) {
    // Save and stop. The next cron tick (or the next manual POST ?resume=1)
    // picks up from here in a fresh invocation. No self-chaining -- see the
    // RUN_WINDOW_UTC_HOUR comment near the top of this file.
    delete progress.lockUntil;
    await kvPutWithRetry(env.CHASE_INDEX_KV, KEY_PROGRESS, JSON.stringify(progress));
    return { done: false, progress: `${progress.offset}/${total}`, message: "slice complete; next cron tick (or POST ?resume=1) continues" };
  }

  // Every card is refreshed: publish from this (fresh, un-nested) invocation.
  recomputeIndex(progress.sets, progress.today);

  const failureRate = total > 0 ? progress.failures.length / total : 0;
  const status = {
    ranAt: progress.today,
    total,
    failed: progress.failures.length,
    failureRate: Math.round(failureRate * 100) / 100,
    sampleFailures: progress.failures.slice(0, 5),
    ...holdingsHealth(progress.sets, progress.today),
  };

  // Guard: a run where most cards failed (bad/expired API key, JustTCG
  // outage, etc.) produces mostly placeholder data, not a real update.
  // Publishing it would stamp today's date on the index AND overwrite the
  // good, accumulated history from previous runs -- turning a one-day API
  // outage into a permanent data loss. Skip the publish and leave the last
  // good payload live instead; `refresh:last_status` still records that this
  // run happened and failed, so it's visible via GET /api/refresh-status
  // instead of silently vanishing.
  if (failureRate > MAX_FAILURE_RATE_TO_PUBLISH) {
    await env.CHASE_INDEX_KV.put(KEY_LAST_STATUS, JSON.stringify({ ...status, published: false }));
    await env.CHASE_INDEX_KV.delete(KEY_PROGRESS);
    return {
      done: true,
      published: false,
      reason: `${progress.failures.length}/${total} cards failed to refresh (>${Math.round(MAX_FAILURE_RATE_TO_PUBLISH * 100)}% threshold) -- kept yesterday's published data instead of overwriting it`,
      status,
    };
  }

  const payload = {
    index_name: chaseIndexData.index_name,
    last_updated: progress.today,
    sets: progress.sets,
    note:
      `Auto-refreshed ${progress.today} via JustTCG (condition=${CONDITION}, ` +
      `priceHistoryDuration=${PRICE_HISTORY_DURATION}), processed in batches of ` +
      `${BATCH_SIZE} to stay under Cloudflare's per-invocation subrequest limit. ` +
      `Eligibility gate: ${SET_ELIGIBILITY_DAYS} days. Max ${MAX_GOLD_PER_SET} gold per set.` +
      (progress.failures.length
        ? ` ${progress.failures.length} card(s) failed to refresh and kept their last known price: ${progress.failures.slice(0, 5).join("; ")}${progress.failures.length > 5 ? "..." : ""}`
        : ""),
  };
  let publishRetries = 0;
  try {
    publishRetries = await kvPutWithRetry(env.CHASE_INDEX_KV, CACHE_KEY_LATEST, JSON.stringify(payload));
  } catch (err) {
    // Publishing failed after retries. Record it where the healthcheck and
    // /api/refresh-status can see it (best effort -- this write may fail
    // too), leave refresh:progress in place so ?resume=1 can retry just the
    // publish step, then surface the error.
    const failure = { ...status, published: false, publishError: String(err && err.message || err), publishAttempts: KV_PUT_RETRIES + 1 };
    try { await env.CHASE_INDEX_KV.put(KEY_LAST_STATUS, JSON.stringify(failure)); } catch { /* reported via the throw below */ }
    throw new Error(`publish failed after ${KV_PUT_RETRIES + 1} attempts: ${failure.publishError}`);
  }
  await kvPutWithRetry(env.CHASE_INDEX_KV, KEY_LAST_STATUS, JSON.stringify({ ...status, published: true, publishRetries }));
  await env.CHASE_INDEX_KV.delete(KEY_PROGRESS);
  try { await mirrorChaseIndex(env, payload); } catch (err) { console.error("D1 mirror failed", err); }
  return { done: true, total, published: true, publishRetries, payload };
}

// -- Routine mirror (D1) ---------------------------------------------------------
// The scheduled Claude routines (Spike Reports, Tome Cards tiles, morning health
// check) can't reach *.workers.dev from their sandbox but can query D1 through the
// Cloudflare connector. Whenever a published payload isn't in D1 yet, copy the
// same public (teaser) response GET /api/chase-index serves without a key into the
// tome-routine-data database (binding ROUTINE_DB). Only the teaser goes in: the
// full holdings payload stays behind the subscriber gate. Without the binding this
// is a no-op. Schema: dashboards/routine-data/migrations/0001_init.sql.
async function mirrorChaseIndex(env, payload) {
  if (!env.ROUTINE_DB || !env.CHASE_INDEX_KV) return { skipped: true };
  if (!payload) {
    const cached = await env.CHASE_INDEX_KV.get(CACHE_KEY_LATEST);
    if (!cached) return { skipped: true, reason: "no published payload in KV" };
    payload = JSON.parse(cached);
  }
  const forDate = String(payload.last_updated || "");
  if (!forDate) return { skipped: true, reason: "payload has no last_updated" };
  const teaser = buildTeaser(payload);
  const body = JSON.stringify(teaser);
  const existing = await env.ROUTINE_DB.prepare(
    "SELECT body FROM feed_snapshots WHERE feed = 'tcg.chase_index' AND league = '' AND for_date = ?1"
  ).bind(forDate).first();
  if (existing && existing.body === body) return { skipped: true, reason: "already mirrored", forDate };
  const now = new Date().toISOString();
  await env.ROUTINE_DB.batch([
    env.ROUTINE_DB.prepare(
      `INSERT INTO feed_snapshots (feed, league, for_date, captured_at, status, body, last_error, last_error_at)
       VALUES ('tcg.chase_index', '', ?1, ?2, 200, ?3, NULL, NULL)
       ON CONFLICT (feed, league, for_date) DO UPDATE SET captured_at = excluded.captured_at, status = 200, body = excluded.body, last_error = NULL, last_error_at = NULL`
    ).bind(forDate, now, body),
    env.ROUTINE_DB.prepare("INSERT OR REPLACE INTO mirror_runs (worker, ran_at, ok, detail) VALUES ('tome-tcg', ?1, 1, ?2)")
      .bind(now, JSON.stringify({ forDate, indexPoints: teaser.indexHistory.length, lastIndexDate: teaser.indexHistory.slice(-1)[0]?.date || null })),
  ]);
  return { mirrored: true, forDate };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // CACHE POLICY. There was none, and a response with no Cache-Control is not
    // "uncached" -- it is cached at whatever interval a browser or intermediary
    // feels like. The index is rebuilt once a day, so a reader was being served
    // hours-old JSON with no way to tell: the dashboard sat showing a level and
    // a daily change from a previous build while the API had moved on. Five
    // minutes is longer than any refresh takes and short enough that nobody
    // looks at yesterday's numbers believing they are today's.
    const corsHeaders = {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS, POST",
      "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token, X-Tome-Key, X-Tome-Sub",
      "Content-Type": "application/json",
    };

    if (request.method !== "OPTIONS") {
      const limited = await rateLimited(request, env, corsHeaders);
      if (limited) return limited;
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (url.pathname === "/api/chase-index") {
      const cached = env.CHASE_INDEX_KV ? await env.CHASE_INDEX_KV.get(CACHE_KEY_LATEST) : null;
      // Cold start / KV not populated yet -- serve the bundled seed so the
      // page still renders, but flag it so a stale response is obvious from
      // the API itself rather than silently passing as live data.
      const payload = cached
        ? JSON.parse(cached)
        : {
            ...chaseIndexData,
            note: `${chaseIndexData.note} [STALE: serving bundled seed data, no KV cache yet -- POST /api/refresh or wait for the next cron run]`,
          };
      if (await isSubscriber(request, url, env)) {
        // The stored payload is only the raw sets. Everything the page draws
        // from the index math (the points series, breadth, Market Health,
        // the age gradient) is derived in buildTeaser, so a subscriber used to
        // get none of it: the "Is modern Pokemon healthy" module rendered
        // blank and the trend chart fell back to the old dollar sum of fifty
        // prices. Attach the same derived fields the public response carries,
        // so a paying reader never sees less than a free one.
        const derived = buildTeaser(payload);
        const full = {
          ...payload,
          indexHistory: derived.indexHistory,
          indexBasis: derived.indexBasis,
          reconstitutions: derived.reconstitutions,
          health: derived.health,
          breadthHistory: derived.breadthHistory,
          ageGradient: derived.ageGradient,
          seriesExcludes: derived.seriesExcludes,
        };
        return new Response(JSON.stringify(full), { headers: corsHeaders });
      }
      return new Response(JSON.stringify(buildTeaser(payload)), { headers: corsHeaders });
    }

    // Quick health check for the daily refresh, independent of the cron's
    // fire-and-forget ctx.waitUntil() (which has no other visible output).
    // Written on every run, success or failure -- see processBatch().
    if (url.pathname === "/api/refresh-status") {
      const status = env.CHASE_INDEX_KV ? await env.CHASE_INDEX_KV.get(KEY_LAST_STATUS, "json") : null;
      return new Response(JSON.stringify(status || { note: "no refresh has run yet" }), { headers: corsHeaders });
    }

    if (url.pathname === "/api/mirror" && request.method === "POST") {
      if (!checkAdminToken(request, env)) {
        return new Response(JSON.stringify({ error: "Invalid or missing admin token." }), { status: 401, headers: corsHeaders });
      }
      return new Response(JSON.stringify(await mirrorChaseIndex(env)), { headers: corsHeaders });
    }

    if (url.pathname === "/api/refresh" && request.method === "POST") {
      const resume = url.searchParams.get("resume") === "1";
      // The admin token works for both; the per-run chain nonce only for
      // resume=1 (that's what the worker hands itself between batches). An
      // operator can therefore POST ?resume=1 with the admin token to retry
      // just the publish step after a failed run, without re-fetching cards.
      const authorized = checkAdminToken(request, env);
      if (!authorized) {
        return new Response(JSON.stringify({ error: "Invalid or missing admin token." }), { status: 401, headers: corsHeaders });
      }
      if (!env.JUSTTCG_API_KEY) {
        return new Response(JSON.stringify({ error: "JUSTTCG_API_KEY not set -- wrangler secret put JUSTTCG_API_KEY" }), {
          status: 500,
          headers: corsHeaders,
        });
      }
      if (!env.CHASE_INDEX_KV) {
        return new Response(JSON.stringify({ error: "CHASE_INDEX_KV not bound -- check wrangler.toml" }), {
          status: 500,
          headers: corsHeaders,
        });
      }
      // Each POST does ONE slice. No resume param = start a fresh run from
      // card 0; ?resume=1 = continue the run in KV. To run a whole refresh by
      // hand, loop on ?resume=1 until the response has done:true (see README).
      const result = await processBatch(env, resume);
      return new Response(JSON.stringify(result), { headers: corsHeaders });
    }

    return new Response("Not found", { status: 404, headers: corsHeaders });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(mirrorChaseIndex(env).catch((err) => console.error("D1 mirror failed", err)));
    // One tick per minute during RUN_WINDOW_UTC_HOUR. Each tick: if a run is
    // in progress, do its next slice (the tick that does the last slice also
    // publishes); if today's run is already published, do nothing; if no run
    // exists for today, start one. ~30 slices at one per minute finishes and
    // publishes about 30-35 minutes into the hour.
    const today = new Date().toISOString().slice(0, 10);
    const existing = env.CHASE_INDEX_KV ? await env.CHASE_INDEX_KV.get(KEY_PROGRESS, "json") : null;
    if (existing && existing.today !== today) {
      // Yesterday's run never finished (window ran out). Finish and publish
      // it anyway from here -- a day-late price is better than a hole -- and
      // today's run starts on the next tick once this one has published.
      ctx.waitUntil(processBatch(env, true));
      return;
    }
    if (!existing) {
      const status = env.CHASE_INDEX_KV ? await env.CHASE_INDEX_KV.get(KEY_LAST_STATUS, "json") : null;
      if (status && status.ranAt === today && status.published) return; // already done today
      // Starting late in the window is fine: whatever isn't finished by the
      // end of the hour is completed and published by tomorrow's first tick.
    }
    ctx.waitUntil(processBatch(env, !!existing));
  },
};

