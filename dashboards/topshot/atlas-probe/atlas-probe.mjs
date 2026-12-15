// Read-only probe of Dapper's public GetCheapestListingsPerEdition endpoint.
// Sends a few small POSTs (Connect JSON) and reports what comes back. Writes nothing anywhere.
const ENDPOINT = "https://api.production.atlas.dapperlabs.com/public/atlas.v1.MarketplaceService/GetCheapestListingsPerEdition";
const BODIES = [{}, { limit: 100 }, { pageSize: 100 }, { first: 100 }, { pagination: { limit: 100 } }, { filters: {} }];
const KEEP = /ratelimit|retry-after|cf-cache|cf-mitigated|server|content-type|connect-|grpc-|cache-control|^age$/i;
const CURSOR_KEY = /cursor|token|next|after/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(body) {
  const t0 = Date.now();
  const rec = { body };
  try {
    const r = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Connect-Protocol-Version": "1", Accept: "application/json" },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    rec.status = r.status;
    rec.ms = Date.now() - t0;
    rec.bytes = text.length;
    rec.headers = Object.fromEntries([...r.headers].filter(([k]) => KEEP.test(k)));
    let json = null;
    try { json = JSON.parse(text); } catch {}
    rec._json = json;
    rec._text = text;
  } catch (e) {
    rec.error = String(e && e.message || e);
    rec.ms = Date.now() - t0;
  }
  return rec;
}

// Arrays anywhere in the first two levels, with their length.
export function arraysIn(j) {
  const out = [];
  if (Array.isArray(j)) out.push(["$", j]);
  else if (j && typeof j === "object") {
    for (const [k, v] of Object.entries(j)) {
      if (Array.isArray(v)) out.push([k, v]);
      else if (v && typeof v === "object") for (const [k2, v2] of Object.entries(v)) if (Array.isArray(v2)) out.push([k + "." + k2, v2]);
    }
  }
  return out;
}
export function shape(j) {
  const s = { topKeys: j && typeof j === "object" ? Object.keys(j) : typeof j };
  s.arrays = arraysIn(j).map(([path, a]) => ({ path, length: a.length, firstItem: JSON.stringify(a[0] ?? null).slice(0, 1500), secondItem: JSON.stringify(a[1] ?? null).slice(0, 600) }));
  s.scalars = {};
  const walk = (o, pre) => {
    for (const [k, v] of Object.entries(o || {})) {
      if (v == null || typeof v !== "object") s.scalars[pre + k] = String(v).slice(0, 200);
      else if (!Array.isArray(v) && pre.split(".").length < 3) walk(v, pre + k + ".");
    }
  };
  if (j && typeof j === "object" && !Array.isArray(j)) walk(j, "");
  return s;
}
export function cursorOf(j) {
  let found = null;
  const walk = (o, pre) => {
    for (const [k, v] of Object.entries(o || {})) {
      if (found) return;
      if (typeof v === "string" && v && CURSOR_KEY.test(k)) found = { path: pre + k, value: v };
      else if (v && typeof v === "object" && !Array.isArray(v)) walk(v, pre + k + ".");
    }
  };
  if (j && typeof j === "object") walk(j, "");
  return found;
}
export function nameHits(text, names) {
  const hits = [];
  for (const n of names) {
    let at = text.indexOf(n), c = 0;
    while (at !== -1 && c < 3) { hits.push({ name: n, around: text.slice(Math.max(0, at - 500), at + 500) }); at = text.indexOf(n, at + 1); c++; }
  }
  return hits;
}
function firstItemKey(j) {
  const a = arraysIn(j)[0];
  return a ? JSON.stringify(a[1][0] ?? null).slice(0, 120) : null;
}

export async function runProbe(where, { burst = false } = {}) {
  const out = { where, at: new Date().toISOString(), calls: [] };
  let firstOk = null;
  for (const body of BODIES) {
    const rec = await call(body);
    const view = { body: rec.body, status: rec.status, ms: rec.ms, bytes: rec.bytes, headers: rec.headers, error: rec.error };
    if (rec.status === 200 && rec._json) {
      const arrs = arraysIn(rec._json);
      view.itemCounts = arrs.map(([p, a]) => p + ":" + a.length).join(", ");
      view.cursor = cursorOf(rec._json);
      if (!firstOk) { firstOk = rec; view.shape = shape(rec._json); }
      else view.firstItemStart = firstItemKey(rec._json);
    } else if (rec._text != null) {
      view.text = rec._text.slice(0, 500);
    }
    const hits = rec._text ? nameHits(rec._text, ["Miroti", "Frazier"]) : [];
    if (hits.length) view.nameHits = hits;
    out.calls.push(view);
    if (rec.status === 429) break;
    await sleep(500);
  }
  // Second page, if the first good answer carries a cursor-like field.
  if (firstOk) {
    const cur = cursorOf(firstOk._json);
    if (cur) {
      out.paging = [];
      for (const name of ["cursor", "pageToken", "after", "nextCursor"]) {
        const rec = await call({ ...firstOk.body, [name]: cur.value });
        out.paging.push({ sentAs: name, status: rec.status, sameFirstItem: rec._json ? firstItemKey(rec._json) === firstItemKey(firstOk._json) : null, firstItemStart: rec._json ? firstItemKey(rec._json) : (rec._text || "").slice(0, 200) });
        await sleep(500);
      }
    }
    if (burst) {
      out.burst = [];
      for (let i = 0; i < 10; i++) {
        const rec = await call(firstOk.body);
        out.burst.push({ status: rec.status, ms: rec.ms, rl: Object.entries(rec.headers || {}).filter(([k]) => /ratelimit|retry/i.test(k)).map((x) => x.join("=")).join(" ") || undefined });
        if (rec.status === 429) break;
      }
    }
  }
  return out;
}
