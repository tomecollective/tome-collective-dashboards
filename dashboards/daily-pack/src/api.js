/* ---------- What the server does with a saved binder. Runs in the Worker, after config.js and engine.js. ---------- */
const HEX_ID = /^sub_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function subId(raw) { let s = String(raw || "").trim().toLowerCase(); if (s && !s.startsWith("sub_")) s = "sub_" + s; return HEX_ID.test(s) ? s : null; }
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
/* Who is this? tome-proxy knows, the same check the dashboards use. With a Beehiiv key set here instead, it asks Beehiiv itself.
   Any reader Beehiiv knows gets a binder; an active one on a paid plan gets the extra pack. */
async function whoIs(sub, env) {
  try {
    let status, paid;
    if (env.AUTH && env.TOME_INTERNAL_TOKEN) {
      const r = await env.AUTH.fetch(new Request("https://tome-proxy/auth/subscription?need=edge&sid=" + encodeURIComponent(sub), { headers: { "X-Tome-Internal": env.TOME_INTERNAL_TOKEN } }));
      if (!r.ok) return { error: "auth " + r.status };
      const b = await r.json(); if (b.reason === "unknown" || !b.status) return { known: false }; status = b.status; paid = (b.tiers || []).length > 0;
    } else if (env.BEEHIIV_API_KEY && env.BEEHIIV_PUBLICATION_ID) {
      const hit = seen.get(sub); if (hit && Date.now() - hit.at < 6e5) return hit.who;
      const r = await fetch(`https://api.beehiiv.com/v2/publications/${env.BEEHIIV_PUBLICATION_ID}/subscriptions/${encodeURIComponent(sub)}?expand[]=premium_tiers`, { headers: { Authorization: "Bearer " + env.BEEHIIV_API_KEY, Accept: "application/json" } });
      if (r.status === 404) return { known: false }; if (!r.ok) return { error: "beehiiv " + r.status };
      const d = (await r.json()).data || {}; status = d.status; paid = [...(d.premium_tiers || d.subscription_premium_tiers || []), ...(d.subscription_premium_tier_names || [])].length > 0;
    } else return { error: "not set up" };
    const active = String(status).toLowerCase() === "active", who = { known: true, extra: active && (env.EXTRA_PACK_FOR === "any" || paid) };
    if (seen.size > 5000) seen.clear(); seen.set(sub, { at: Date.now(), who }); return who;
  } catch (e) { return { error: String(e && e.message) }; }
}
const seen = new Map();
/* The leaderboard: everyone's best score of each day this week, highest first. Equal scores share a place. */
const BOARD_SQL = `WITH t AS (SELECT sub_id, day, score, RANK() OVER (ORDER BY score DESC) AS place, COUNT(*) OVER () AS n FROM rounds WHERE week = ?1)
  SELECT t.sub_id, t.day, t.score, t.place, t.n, nicks.nick FROM t LEFT JOIN nicks ON nicks.sub_id = t.sub_id WHERE t.place <= ?2 OR t.sub_id = ?3 ORDER BY t.place, t.day, nicks.nick LIMIT 80`;
async function boardFor(env, week, sub) {
  const { results } = await env.DB.prepare(BOARD_SQL).bind(week, CONFIG.BOARD.show, sub || "").all();
  const row = r => ({ place: r.place, name: r.nick || "New reader", day: r.day, score: r.score, me: !!sub && r.sub_id === sub }); // never sends anyone's id
  return { week, of: results.length ? results[0].n : 0, top: results.filter(r => r.place <= CONFIG.BOARD.show).slice(0, 50).map(row), mine: results.filter(r => r.sub_id === sub).map(row) };
}
const keepBest = (env, sub, day, score) => env.DB.prepare("INSERT INTO rounds (sub_id, day, week, score) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(sub_id, day) DO UPDATE SET score = MAX(score, excluded.score)").bind(sub, day, weekOf(day), score).run();
/* Everyone starts with a name made up from two word lists. Logged-in readers can type their own, see setName below. */
const NICK_A = ["Dusty","Golden","Midnight","Paperback","Hardcover","Speedy","Clever","Cosmic","Velvet","Thunder","Sunny","Mighty","Quiet","Lucky","Rocket","Marble","Neon","Copper","Jolly","Swift","Brave","Electric","Frosty","Maple","Turbo","Silver","Wild","Humble","Royal","Zigzag"];
const NICK_B = ["Bookworm","Page","Chapter","Bookmark","Author","Novel","Footnote","Librarian","Inkwell","Epilogue","Paragraph","Atlas","Almanac","Scribe","Quill","Index","Preface","Sequel","Storyteller","Dribbler","Rebounder","Swish","Hooper","Backboard","Crossover","Sixth Man","Buzzer","Point Guard","Fast Break","Layup"];
const pick = a => a[Math.floor(secureRandom() * a.length)];
async function nickFor(env, sub, change) {
  const has = await env.DB.prepare("SELECT nick FROM nicks WHERE sub_id = ?1").bind(sub).first(); if (has && !change) return has.nick;
  for (let i = 0; i < 8; i++) { const nick = `${pick(NICK_A)} ${pick(NICK_B)} ${1 + Math.floor(secureRandom() * 99)}`;
    const w = await env.DB.prepare("INSERT INTO nicks (sub_id, nick) VALUES (?1, ?2) ON CONFLICT(sub_id) DO UPDATE SET nick = excluded.nick WHERE NOT EXISTS (SELECT 1 FROM nicks WHERE nick = excluded.nick)").bind(sub, nick).run().catch(() => null); if (w && w.meta.changes) return nick; }
  return has ? has.nick : "New reader";
}
/* The word filter, kept in rot13 so this file stays readable. ANYWHERE is caught inside a longer word too, WORDS only on their own. It can't catch everything, so an admin can reset a name. */
const rot13 = s => s.replace(/[a-z]/g, c => String.fromCharCode((c.charCodeAt(0) - 84) % 26 + 97)).split(" ");
const ANYWHERE = rot13("shpx fuvg ovgpu phag avttre avttn snttbg juber fyhg chffl cravf intvan qvyqb cbea zbyrfg crqbcuvy uvgyre ergneq nffubyr oybjwbo unaqwbo wvmm znfgheong betnfz uragnv genaal jrgonpx gvggvrf obbof zbgures onfgneq xvyylbhefrys wnpxbss ohggcyht");
const WORDS = new Set(rot13("nff nffrf nefr gvg gvgf obbo nany nahf frk frkl encr encrq encre encrf encvfg encvfgf ubr ubrf snt sntf tbbx fcvp pbba xvxr puvax anmv anmvf pbpx pbpxf qvpx qvpxf phz phzf crqb xlf jgs zvys urvy uryy qnza cvff fhvpvqr xxx"));
const OURS = new Set(["tome", "admin", "admins", "administrator", "mod", "moderator", "staff", "official", "everyone"]); // only an admin may sound like the site
const LOOKS = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b" };
function badName(name, boss) {
  const parts = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[ '_-]+/).filter(Boolean).map(w => /[a-z]/.test(w) ? w.replace(/[0134578]/g, d => LOOKS[d]) : w), spaced = parts.join(" ").replace(/\b(\w) (?=\w\b)/g, "$1").split(" "); // "s p a c e d" reads as one word
  if (!boss && (parts.some(w => OURS.has(w)) || /^new reader$/i.test(name))) return true;
  return [...parts, ...spaced].some(w => [w, w.replace(/(.)\1{2,}/g, "$1$1"), w.replace(/(.)\1{2,}/g, "$1")].some(x => WORDS.has(x) || ANYWHERE.some(b => x.includes(b))) || ANYWHERE.some(b => !/(.)\1/.test(b) && w.replace(/(.)\1+/g, "$1").includes(b)));
}
async function setName(env, sub, raw) {
  const t = tidyName(raw); if (t.error) return t;
  const held = await env.DB.prepare("SELECT json_extract(state, '$.noName') AS held FROM binders WHERE sub_id = ?1").bind(sub).first(); if (held && held.held) return { error: "held" };
  if (badName(t.name, await isAdmin(env, sub))) return { error: "words" };
  const w = await env.DB.prepare("INSERT INTO nicks (sub_id, nick) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM nicks WHERE nick = ?2 COLLATE NOCASE AND sub_id <> ?1) ON CONFLICT(sub_id) DO UPDATE SET nick = excluded.nick").bind(sub, t.name).run().catch(() => null);
  return w && w.meta.changes ? t : { error: "taken" };
}
const newSeed = () => [...crypto.getRandomValues(new Uint8Array(10))].map(x => x.toString(16).padStart(2, "0")).join(""); // different drops every round
/* Someone who isn't logged in plays on a signed seed. If they log in the same day, their best round can be checked and counted. */
const sign = async (env, t) => { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("guest round " + t + " " + (env.TOME_INTERNAL_TOKEN || env.BEEHIIV_API_KEY || ""))); return [...new Uint8Array(h).slice(0, 10)].map(x => x.toString(16).padStart(2, "0")).join(""); };
async function guestSeed(env, now) { const t = now.toString(36) + "." + Math.floor(secureRandom() * 1e9).toString(36); return "g." + t + "." + await sign(env, t); }
async function guestRound(env, g, now) { const m = g && /^g\.(([0-9a-z]{6,10})\.[0-9a-z]{1,7})\.([0-9a-f]{20})$/.exec(g.seed); if (!m || m[3] !== await sign(env, m[1])) return null;
  const at = parseInt(m[2], 36), R = dayKey(at) === dayKey(now) && replay(g.seed, g.moves); return R && R.score && R.t / HOOP.tps * 1000 <= now - at + 3000 ? R : null; }
const LATE = 15 * 6e4; // a round begun before midnight may finish a little after it, and a week is settled once those are in
/* Gifts. An admin (a subscription id in the admins table) sends packs to one player or to everyone who has a binder.
   Each binder remembers the last gift it has seen, so each one arrives once, and a new binder starts after the gifts already sent. */
const isAdmin = async (env, sub) => !!await env.DB.prepare("SELECT 1 AS yes FROM admins WHERE sub_id = ?1").bind(sub).first();
async function openGifts(env, S, sub, fresh) {
  if (fresh || typeof S.gift !== "number") { S.gift = (await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM gifts WHERE id > ?1").bind(0).first()).id; return true; }
  const { results } = await env.DB.prepare("SELECT id, packs, tales FROM gifts WHERE id > ?1 AND (sub_id = ?2 OR sub_id = '*') ORDER BY id").bind(S.gift, sub).all();
  for (const g of results) { giveGift(S, g.packs, g.tales); S.gift = g.id; } return results.length > 0;
}
const findReader = (env, key) => env.DB.prepare("SELECT b.sub_id, n.nick FROM binders b LEFT JOIN nicks n ON n.sub_id = b.sub_id WHERE b.sub_id = ?1 OR n.nick = ?2 COLLATE NOCASE").bind(subId(key) || "", key).first();
async function adminDesk(env, sub, body, now) {
  let sent = null, reset, error = "";
  if (body.reset) { const r = body.reset, who = await findReader(env, String(r.who || "").trim()), hold = r.hold === true; // a made-up name in place of a typed one. hold: they can't type another until a reset without it
    if (!who) error = "nobody"; else {
      await env.DB.prepare("UPDATE binders SET state = json_set(state, '$.noName', json(?2)), ver = ver + 1 WHERE sub_id = ?1").bind(who.sub_id, String(hold)).run();
      reset = { from: who.nick || "That reader", to: await nickFor(env, who.sub_id, true), hold }; } }
  if (body.gift) { const g = body.gift, whole = (v, top) => Number.isInteger(v) && v >= 0 && v <= top, rid = /^[\w-]{8,40}$/.test(g.rid) ? g.rid : null;
    if (!rid || !whole(g.packs, GIFT.packs) || !whole(g.tales, GIFT.tales) || !(g.packs + g.tales)) error = "amount"; else {
      const all = g.to === "*", key = String(g.to || "").trim(), who = all ? null : await findReader(env, key);
      if (!all && !who) error = "nobody"; else {
        await env.DB.prepare("INSERT INTO gifts (sub_id, packs, tales, rid, sent_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(rid) DO NOTHING").bind(all ? "*" : who.sub_id, g.packs, g.tales, rid, new Date(now).toISOString()).run(); // the same request twice sends one gift
        sent = { to: all ? "everyone" : who.nick || "that reader", packs: g.packs, tales: g.tales }; } } }
  const { results: players } = await env.DB.prepare("SELECT n.nick FROM binders b JOIN nicks n ON n.sub_id = b.sub_id ORDER BY b.updated_at DESC LIMIT ?1").bind(500).all();
  const { results: gifts } = await env.DB.prepare("SELECT g.sub_id = '*' AS every, n.nick, g.packs, g.tales, g.sent_at AS at FROM gifts g LEFT JOIN nicks n ON n.sub_id = g.sub_id ORDER BY g.id DESC LIMIT ?1").bind(8).all();
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM binders WHERE ver > ?1").bind(0).first();
  return { now, sent, reset, error: error || undefined, desk: { n, players: players.map(p => p.nick), gifts: gifts.map(g => ({ to: g.every ? "Everyone" : g.nick || "A reader", packs: g.packs, tales: g.tales, day: dayKey(Date.parse(g.at)) })) } };
}
const PATHS = ["me", "open", "swap", "start", "finish", "board", "nick", "guest", "admin"].map(p => "/api/" + p);

async function handleApi(request, env, path) {
  if (request.method !== "POST") return reply({ error: "method" }, 405);
  if (!PATHS.includes(path)) return reply({ error: "path" }, 404);
  if (env.LIMITER) { try { const r = await env.LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "none" }); if (!r.success) return reply({ error: "slow" }, 429); } catch {} }
  const now = Date.now(), day = dayKey(now), sub = subId(request.headers.get("X-Tome-Sub"));
  if (path === "/api/board" && !sub) return reply({ now, board: await boardFor(env, weekOf(day), null) }); // anyone may look
  if (path === "/api/guest") return reply({ now, seed: await guestSeed(env, now) });
  if (!sub) return reply({ error: "who" }, 401);
  const text = await request.text(); if (text.length > 250000) return reply({ error: "big" }, 413);
  let body; try { body = JSON.parse(text || "{}") || {}; } catch { return reply({ error: "json" }, 400); }
  const who = await whoIs(sub, env);
  if (who.error) { console.error("binder check:", who.error); return reply({ error: "busy" }, 503); }
  if (!who.known) return reply({ error: "who" }, 401);
  if (path === "/api/board") return reply({ now, board: await boardFor(env, weekOf(day), sub) });
  if (path === "/api/nick") { // no name in the request: a new made-up one
    const t = body.name === undefined ? { name: await nickFor(env, sub, true) } : await setName(env, sub, body.name); if (t.error) return reply({ error: t.error }, 400);
    return reply({ now, nick: t.name, board: await boardFor(env, weekOf(day), sub) }); }
  if (path === "/api/admin") return await isAdmin(env, sub) ? reply(await adminDesk(env, sub, body, now)) : reply({ error: "path" }, 404);
  const G = path === "/api/me" ? await guestRound(env, body.guest, now) : null;
  for (let go = 0; go < 6; go++) { // two devices at once: the second one re-reads and tries again, so nothing happens twice
    const row = await env.DB.prepare("SELECT state, ver FROM binders WHERE sub_id = ?1").bind(sub).first();
    let write = !row, result = null, seed = null, moved = 0; const S = row ? JSON.parse(row.state) : freshState(day);
    if (moveCards(S)) write = true;
    const live = S.live && now - S.live.at < 36e5 && (S.live.day === day || dayKey(now - LATE) === S.live.day) ? S.live : null; // the round being played
    if (path === "/api/finish" && live && body.seed === live.seed) { // replay it: the score is worked out here, never sent by the page
      const R = replay(live.seed, body.moves), quick = R && R.t / HOOP.tps * 1000 > now - live.at + 3000; // longer than the time that has passed
      if (!R || quick) return reply({ error: "round" }, 400);
      result = roundSum(R); if (S.today.d === live.day) result.up = endRound(S, R.score);
      else if (R.score) { const k = weekOf(live.day), w = k === S.week.k ? S.week : (S.due = S.due || freshWeek(k)); w.days[live.day] = Math.max(w.days[live.day] || 0, R.score); }
      if (live.day !== day && live.first) S.held++; // finished just after midnight: that day's pack is kept for them
      if (R.score) await keepBest(env, sub, live.day, R.score);
      S.live = null; write = true;
    }
    if ((!row || path === "/api/me") && await openGifts(env, S, sub, !row)) write = true;
    const roll = rollTo(S, day); write = write || roll.changed; S.subscriber = who.extra;
    if (G) { endRound(S, G.score); moved = G.score; await keepBest(env, sub, day, G.score); write = true; }
    if (S.due && weekOf(dayKey(now - LATE)) > S.due.k) { const b = await boardFor(env, S.due.k, sub); settleWeek(S, b.mine[0] ? { place: b.mine[0].place, of: b.of, score: b.mine[0].score } : null); write = true; }
    const rid = /^[\w-]{8,40}$/.test(body.rid) ? body.rid : "", again = rid && S.sent && S.sent.rid === rid; // the reply got lost and the page asked again: same cards, nothing opened twice
    if (again) result = S.sent.result;
    if (path === "/api/open" && !again) { result = PACKS.includes(body.kind) ? openPack(S, body.kind, secureRandom) : null; write = write || !!result; }
    if (path === "/api/swap" && !again) { result = RARITIES.includes(body.rarity) ? exchange(S, body.rarity, secureRandom) : null; write = write || !!result; }
    if ((path === "/api/open" || path === "/api/swap") && result && !again && rid) S.sent = { rid, result };
    if (path === "/api/start") { seed = newSeed(); S.live = { day, at: now, seed, first: !S.today.round.n }; write = true; }
    if (path === "/api/me" && body.saw) { const news = body.saw === "gift" ? S.gave : S.last; if (news) { news.seen = true; write = true; } }
    if (write) {
      const s = JSON.stringify(S), at = new Date(now).toISOString();
      const w = row ? await env.DB.prepare("UPDATE binders SET state = ?2, ver = ver + 1, updated_at = ?3 WHERE sub_id = ?1 AND ver = ?4").bind(sub, s, at, row.ver).run()
        : await env.DB.prepare("INSERT INTO binders (sub_id, state, ver, created_at, updated_at) VALUES (?1, ?2, 1, ?3, ?3) ON CONFLICT(sub_id) DO NOTHING").bind(sub, s, at).run();
      if (!w.meta.changes) continue;
    }
    const { sent, live: open, gift, ...state } = S, out = { now, state, result, moved, newSeason: roll.newSeason, seed };
    if (path === "/api/me" || path === "/api/finish" || path === "/api/start") { out.nick = await nickFor(env, sub); out.board = await boardFor(env, weekOf(day), sub); }
    if (path === "/api/me") out.admin = await isAdmin(env, sub);
    return reply(out);
  }
  return reply({ error: "busy" }, 503);
}
export default { async fetch(request, env) {
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/")) { try { return await handleApi(request, env, path); } catch (e) { console.error("binder:", e && e.message); return reply({ error: "busy" }, 503); } }
  return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
} };
export { subId, freshState, openPack, rollTo, addDays, CARD_IDS, HOOP, newRound, stepRound, newMoves, noteMove, packMoves, replay, weekOf };
