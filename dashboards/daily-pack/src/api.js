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
/* The leaderboard: each player's best days of the week, added up. Equal totals share a place. */
const BOARD_SQL = `WITH t AS (SELECT sub_id, score, ROW_NUMBER() OVER (PARTITION BY sub_id ORDER BY score DESC, day) AS i FROM rounds WHERE week = ?1 AND game = ?4),
  s AS (SELECT sub_id, SUM(score) AS total FROM t WHERE i <= ${CONFIG.BOARD.countDays} GROUP BY sub_id),
  p AS (SELECT s.sub_id, s.total, RANK() OVER (ORDER BY s.total DESC) AS place, COUNT(*) OVER () AS players FROM s)
  SELECT p.sub_id, p.total, p.place, p.players, n.nick FROM p LEFT JOIN nicks n ON n.sub_id = p.sub_id`;
const boardsFor = async (env, week, sub) => ({ hoop: await boardFor(env, week, sub, "hoop"), book: await boardFor(env, week, sub, "book") });
async function boardFor(env, week, sub, game) {
  const { results } = await env.DB.prepare(BOARD_SQL + " WHERE p.place <= ?2 OR p.sub_id = ?3 ORDER BY p.place, n.nick LIMIT 60").bind(week, CONFIG.BOARD.show, sub || "", game).all();
  const row = r => ({ place: r.place, name: r.nick || "New reader", total: r.total, me: !!sub && r.sub_id === sub });
  return { week, of: results.length ? results[0].players : 0, top: results.filter(r => r.place <= CONFIG.BOARD.show).slice(0, 50).map(row), me: results.filter(r => r.sub_id === sub).map(row)[0] || null }; // never sends anyone's id
}
/* Names on the board are made up from two word lists, so nobody types one and nobody's real name shows. */
const NICK_A = ["Dusty","Golden","Midnight","Paperback","Hardcover","Speedy","Clever","Cosmic","Velvet","Thunder","Sunny","Mighty","Quiet","Lucky","Rocket","Marble","Neon","Copper","Jolly","Swift","Brave","Electric","Frosty","Maple","Turbo","Silver","Wild","Humble","Royal","Zigzag"];
const NICK_B = ["Bookworm","Page","Chapter","Bookmark","Author","Novel","Footnote","Librarian","Inkwell","Epilogue","Paragraph","Atlas","Almanac","Scribe","Quill","Index","Preface","Sequel","Storyteller","Dribbler","Rebounder","Swish","Hooper","Backboard","Crossover","Sixth Man","Buzzer","Point Guard","Fast Break","Layup"];
const pick = a => a[Math.floor(secureRandom() * a.length)];
async function nickFor(env, sub, change) {
  const has = await env.DB.prepare("SELECT nick FROM nicks WHERE sub_id = ?1").bind(sub).first(); if (has && !change) return has.nick;
  for (let i = 0; i < 8; i++) { const nick = `${pick(NICK_A)} ${pick(NICK_B)} ${1 + Math.floor(secureRandom() * 99)}`;
    const w = await env.DB.prepare("INSERT INTO nicks (sub_id, nick) VALUES (?1, ?2) ON CONFLICT(sub_id) DO UPDATE SET nick = excluded.nick WHERE NOT EXISTS (SELECT 1 FROM nicks WHERE nick = excluded.nick)").bind(sub, nick).run().catch(() => null); if (w && w.meta.changes) return nick; }
  return has ? has.nick : "New reader";
}
async function seedFor(env, day, game) { // the same drops for everyone that day, and nobody can work them out before it starts
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("daily round " + game + " " + day + " " + (env.TOME_INTERNAL_TOKEN || env.BEEHIIV_API_KEY || ""))); return [...new Uint8Array(h).slice(0, 8)].map(x => x.toString(16).padStart(2, "0")).join(""); }
/* Someone who isn't logged in plays on a signed seed. If they then log in for the very first time, that round can be checked and counted. */
const sign = async (env, t) => { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("guest round " + t + " " + (env.TOME_INTERNAL_TOKEN || env.BEEHIIV_API_KEY || ""))); return [...new Uint8Array(h).slice(0, 10)].map(x => x.toString(16).padStart(2, "0")).join(""); };
async function guestSeed(env, now) { const t = now.toString(36) + "." + Math.floor(secureRandom() * 1e9).toString(36); return "g." + t + "." + await sign(env, t); }
async function guestRound(env, g, now) { const m = g && /^g\.(([0-9a-z]{6,10})\.[0-9a-z]{1,7})\.([0-9a-f]{20})$/.exec(g.seed); if (!m || m[3] !== await sign(env, m[1])) return null;
  const at = parseInt(m[2], 36), R = dayKey(at) === dayKey(now) && GAMES.includes(g.game) && replay(g.seed, g.moves, g.game); return R && R.t / ROUND.tps * 1000 <= now - at + 3000 ? R : null; }
const LATE = 15 * 6e4; // a round begun before midnight may finish a little after it, and a week is settled once those are in
const PATHS = ["me", "open", "swap", "start", "finish", "board", "nick", "guest"].map(p => "/api/" + p);

async function handleApi(request, env, path) {
  if (request.method !== "POST") return reply({ error: "method" }, 405);
  if (!PATHS.includes(path)) return reply({ error: "path" }, 404);
  if (env.LIMITER) { try { const r = await env.LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "none" }); if (!r.success) return reply({ error: "slow" }, 429); } catch {} }
  const now = Date.now(), day = dayKey(now), sub = subId(request.headers.get("X-Tome-Sub"));
  if (path === "/api/board" && !sub) return reply({ now, board: await boardsFor(env, weekOf(day), null) }); // anyone may look
  if (path === "/api/guest") return reply({ now, seed: await guestSeed(env, now) });
  if (!sub) return reply({ error: "who" }, 401);
  const text = await request.text(); if (text.length > 250000) return reply({ error: "big" }, 413);
  let body; try { body = JSON.parse(text || "{}") || {}; } catch { return reply({ error: "json" }, 400); }
  const who = await whoIs(sub, env);
  if (who.error) { console.error("binder check:", who.error); return reply({ error: "busy" }, 503); }
  if (!who.known) return reply({ error: "who" }, 401);
  if (path === "/api/board") return reply({ now, board: await boardsFor(env, weekOf(day), sub) });
  if (path === "/api/nick") return reply({ now, nick: await nickFor(env, sub, true), board: await boardsFor(env, weekOf(day), sub) });
  for (let go = 0; go < 6; go++) { // two devices at once: the second one re-reads and tries again, so nothing happens twice
    const row = await env.DB.prepare("SELECT state, ver FROM binders WHERE sub_id = ?1").bind(sub).first();
    let S, moved = 0, write = !row, result = null, seed = null;
    if (row) S = JSON.parse(row.state); else { S = freshState(day); const R = await guestRound(env, body.guest, now);
      if (R && R.score) { startRound(S, R.g); endRound(S, R.g, roundSum(R)); moved = R.score; await env.DB.prepare("INSERT INTO rounds (sub_id, game, day, week, score) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(sub_id, game, day) DO NOTHING").bind(sub, R.g, day, weekOf(day), R.score).run(); } }
    const live = S.live && now - S.live.at < 36e5 && (S.live.day === day || dayKey(now - LATE) === S.live.day) ? S.live : null; // the round being played
    if (path === "/api/finish" && live && body.day === live.day && body.game === live.game) { // replay it: the score is worked out here, never sent by the page
      const R = replay(await seedFor(env, live.day, live.game), body.moves, live.game), quick = R && R.t / ROUND.tps * 1000 > now - live.at + 3000; // longer than the time that has passed
      if (!R || quick) return reply({ error: "round" }, 400);
      result = roundSum(R); if (S.today.d === live.day) endRound(S, live.game, result);
      else if (result.score) { const k = weekOf(live.day), w = k === S.week.k ? S.week : (S.due = S.due || freshWeek(k)); w[live.game][live.day] = result.score; }
      if (live.day !== day) S.held++; // finished just after midnight: that day's pack is kept for them
      if (result.score) await env.DB.prepare("INSERT INTO rounds (sub_id, game, day, week, score) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(sub_id, game, day) DO NOTHING").bind(sub, live.game, live.day, weekOf(live.day), R.score).run();
      S.live = null; write = true;
    }
    const roll = rollTo(S, day); write = write || roll.changed; S.subscriber = who.extra;
    if (S.due && weekOf(dayKey(now - LATE)) > S.due.k) { const b = await boardsFor(env, S.due.k, sub); settleWeek(S, { hoop: b.hoop.me && { place: b.hoop.me.place, of: b.hoop.of }, book: b.book.me && { place: b.book.me.place, of: b.book.of } }); write = true; }
    const rid = /^[\w-]{8,40}$/.test(body.rid) ? body.rid : "", again = rid && S.sent && S.sent.rid === rid; // the reply got lost and the page asked again: same cards, nothing opened twice
    if (again) result = S.sent.result;
    if (path === "/api/open" && !again) { result = ["daily", "subscriber", "hoop", "book", "held"].includes(body.kind) ? openPack(S, body.kind, secureRandom) : null; write = write || !!result; }
    if (path === "/api/swap" && !again) { result = RARITIES.includes(body.rarity) ? exchange(S, body.rarity, secureRandom) : null; write = write || !!result; }
    if ((path === "/api/open" || path === "/api/swap") && result && !again && rid) S.sent = { rid, result };
    if (path === "/api/start" && GAMES.includes(body.game)) { if (startRound(S, body.game)) { S.live = { day, at: now, game: body.game }; seed = await seedFor(env, day, body.game); } write = true; }
    if (path === "/api/me" && body.saw && S.last) { S.last.seen = true; write = true; }
    if (write) {
      const s = JSON.stringify(S), at = new Date(now).toISOString();
      const w = row ? await env.DB.prepare("UPDATE binders SET state = ?2, ver = ver + 1, updated_at = ?3 WHERE sub_id = ?1 AND ver = ?4").bind(sub, s, at, row.ver).run()
        : await env.DB.prepare("INSERT INTO binders (sub_id, state, ver, created_at, updated_at) VALUES (?1, ?2, 1, ?3, ?3) ON CONFLICT(sub_id) DO NOTHING").bind(sub, s, at).run();
      if (!w.meta.changes) continue;
    }
    const { sent, live: open, ...state } = S, out = { now, state, result, moved, newSeason: roll.newSeason, seed, day };
    if (path === "/api/me" || path === "/api/finish" || path === "/api/start") { out.nick = await nickFor(env, sub); out.board = await boardsFor(env, weekOf(day), sub); }
    return reply(out);
  }
  return reply({ error: "busy" }, 503);
}
export default { async fetch(request, env) {
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/")) { try { return await handleApi(request, env, path); } catch (e) { console.error("binder:", e && e.message); return reply({ error: "busy" }, 503); } }
  return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
} };
export { subId, freshState, openPack, rollTo, addDays, CARD_IDS, ROUND, newRound, stepRound, newMoves, noteMove, packMoves, replay, seedFor, weekOf };
