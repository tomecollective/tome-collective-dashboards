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
    const active = String(status).toLowerCase() === "active", who = { known: true, active, extra: active && (env.EXTRA_PACK_FOR === "any" || paid) };
    if (seen.size > 5000) seen.clear(); seen.set(sub, { at: Date.now(), who }); return who;
  } catch (e) { return { error: String(e && e.message) }; }
}
const seen = new Map();
/* The leaderboard: everyone's best score of each day this week, highest first. Equal scores share a place. */
const BOARD_SQL = `WITH t AS (SELECT sub_id, day, score, 0 AS stage, RANK() OVER (ORDER BY score DESC) AS place, COUNT(*) OVER () AS n FROM rounds WHERE week = ?1)
  SELECT t.sub_id, t.day, t.score, t.stage, t.place, t.n, nicks.nick FROM t LEFT JOIN nicks ON nicks.sub_id = t.sub_id WHERE t.place <= ?2 OR t.sub_id = ?3 ORDER BY t.place, t.day, nicks.nick LIMIT 80`;
/* Survival's board is for one day: the stage reached, then the balls caught, then whoever got there first. */
const DAY_SQL = BOARD_SQL.replace("0 AS stage", "stage").replace("ORDER BY score DESC", "ORDER BY stage DESC, score DESC, at, sub_id").replace("FROM rounds WHERE week", "FROM survival WHERE day");
/* The Top score board for one day. Each player has one row a day, their best. */
const TODAY_SQL = BOARD_SQL.replace("FROM rounds WHERE week", "FROM rounds WHERE day");
async function boardFor(env, key, sub, daily) { // key: the week, or the day. daily: true for Survival, "clock" for one day of Top score mode
  const { results } = await env.DB.prepare(daily === "clock" ? TODAY_SQL : daily ? DAY_SQL : BOARD_SQL).bind(key, CONFIG.BOARD.show, sub || "").all();
  const row = r => ({ place: r.place, name: r.nick || "New reader", day: r.day, score: r.score, ...(daily === true && { stage: r.stage }), me: !!sub && r.sub_id === sub }); // never sends anyone's id
  return { [daily ? "day" : "week"]: key, of: results.length ? results[0].n : 0, top: results.filter(r => r.place <= CONFIG.BOARD.show).slice(0, 50).map(row), mine: results.filter(r => r.sub_id === sub).map(row) };
}
/* One day's Shot Clock scores: the top places, and this player's. Equal scores share a place. */
async function clockDay(env, day, sub) { const { results } = await env.DB.prepare("WITH t AS (SELECT sub_id, score, RANK() OVER (ORDER BY score DESC) AS place, COUNT(*) OVER () AS n FROM rounds WHERE day = ?1) SELECT t.sub_id, t.score, t.place, t.n, nicks.nick FROM t LEFT JOIN nicks ON nicks.sub_id = t.sub_id WHERE t.place <= ?2 OR t.sub_id = ?3 ORDER BY t.place, nicks.nick LIMIT 20").bind(day, CONFIG.DAILY.top, sub || "").all();
  const me = results.find(r => r.sub_id === sub); return { top: results.filter(r => r.place <= CONFIG.DAILY.top).slice(0, 6).map(r => ({ place: r.place, name: r.nick || "New reader", score: r.score, me: !!sub && r.sub_id === sub })), mine: me ? { place: me.place, of: me.n } : null }; }
const boards = async (env, day, sub) => ({ board: { ...await boardFor(env, weekOf(day), sub), ...(survivalOpen(day) && { today: await boardFor(env, day, sub, "clock") }) }, survival: await quietly("survival board:", () => boardFor(env, day, sub, true)) });
const keepBest = (env, sub, day, score) => env.DB.prepare("INSERT INTO rounds (sub_id, day, week, score) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(sub_id, day) DO UPDATE SET score = MAX(score, excluded.score)").bind(sub, day, weekOf(day), score).run();
/* Daily totals, so the games can be tuned from real play: how many rounds ended at each stage or overtime, and how long they took. No player ids. */
const tally = (env, day, kind, step, R) => env.DB.prepare("INSERT INTO totals (day, kind, step, rounds, seconds, points) VALUES (?1, ?2, ?3, 1, ?4, ?5) ON CONFLICT(day, kind, step) DO UPDATE SET rounds = rounds + 1, seconds = seconds + excluded.seconds, points = points + excluded.points").bind(day, kind, step, Math.round(R.t / HOOP.tps), R.score).run();
const keepDay = (env, sub, day, stage, score, at) => env.DB.prepare("INSERT INTO survival (sub_id, day, stage, score, at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(sub_id, day) DO UPDATE SET stage = excluded.stage, score = excluded.score, at = excluded.at WHERE (excluded.stage, excluded.score) > (stage, score)").bind(sub, day, stage, score, at).run();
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
async function guestRound(env, g, now, mode = "clock") { const m = g && /^g\.(([0-9a-z]{6,10})\.[0-9a-z]{1,7})\.([0-9a-f]{20})$/.exec(g.seed); if (!m || m[3] !== await sign(env, m[1])) return null;
  const at = parseInt(m[2], 36); if (dayKey(at) !== dayKey(now)) return null; const parts = mode === "survival" ? g.stages : [g.moves]; if (!Array.isArray(parts) || !parts.length || parts.length > SURVIVAL.stages) return null;
  let R = null, ticks = 0; for (const p of parts) { if (R && !R.cleared) return null; R = replay(g.seed, p, dayKey(at), mode, R && { ...carryOf(R), lev: R.lev + 1 }); if (!R) return null; ticks += R.t; } return R.score && ticks / HOOP.tps * 1000 <= now - at + 3000 ? R : null; }
/* The daily run's seed: the same for everyone that day, and made with the server's own secret, so nobody can work out tomorrow's. It is only ever sent for today. */
const daySeed = async (env, day) => "day." + await sign(env, "survival on " + day);
const AGAIN = 8e3; // a daily try started this recently can be started again without using another, once
const LATE = 15 * 6e4; // a round begun before midnight may finish a little after it, and a week is settled once those are in
/* Gifts. An admin (a subscription id in the admins table) sends packs to one player or to everyone who has a binder.
   Each binder remembers the last gift it has seen, so each one arrives once, and a new binder starts after the gifts already sent. */
const isAdmin = async (env, sub) => !!await env.DB.prepare("SELECT 1 AS yes FROM admins WHERE sub_id = ?1").bind(sub).first();
async function openGifts(env, S, sub, fresh) {
  if (fresh || typeof S.gift !== "number") { S.gift = (await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM gifts WHERE id > ?1").bind(0).first()).id; return true; }
  const { results } = await env.DB.prepare("SELECT id, packs, tales, rid FROM gifts WHERE id > ?1 AND (sub_id = ?2 OR sub_id = '*') ORDER BY id").bind(S.gift, sub).all();
  for (const g of results) { giveGift(S, g.packs, g.tales, g.rid.startsWith(FRIEND) ? 1 : 0); S.gift = g.id; } return results.length > 0;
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
  const { results: gifts } = await env.DB.prepare("SELECT g.sub_id = '*' AS every, n.nick, g.packs, g.tales, g.sent_at AS at FROM gifts g LEFT JOIN nicks n ON n.sub_id = g.sub_id WHERE g.rid NOT LIKE ?2 ORDER BY g.id DESC LIMIT ?1").bind(8, FRIEND + "%").all();
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM binders WHERE ver > ?1").bind(0).first();
  return { now, sent, reset, error: error || undefined, desk: { n, players: players.map(p => p.nick), gifts: gifts.map(g => ({ to: g.every ? "Everyone" : g.nick || "A reader", packs: g.packs, tales: g.tales, day: dayKey(Date.parse(g.at)) })) } };
}
/* ---------- Sharing. A share is one row: a random code, what it shows, and whose it is. The subscription id never leaves this table: the page, the picture and the link have only the code.
   The leaderboard name is looked up each time, so a reset name changes on links already out there. ---------- */
const CODE = /^[0-9A-Za-z]{10}$/, newCode = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789ABCDEFGH"[b & 63]).join("");
async function makeShare(env, sub, key, data, now) { // the same score or card shared again gives the same link
  await env.DB.prepare("INSERT INTO shares (code, sub_id, item, data, made_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(item) DO NOTHING").bind(newCode(), sub, key, JSON.stringify(data), new Date(now).toISOString()).run();
  return (await env.DB.prepare("SELECT code FROM shares WHERE item = ?1").bind(key).first()).code;
}
const modeOf = m => m === "survival" ? "survival" : "clock", shotOf = R => ({ score: R.score, top: R.top, ot: R.ot, ...(R.mode === "survival" && { mode: R.mode, lev: stageOf(R) }) });
async function shareFor(env, sub, body, now) {
  if (!sub) { const mode = modeOf(body.guest && body.guest.mode), R = await guestRound(env, body.guest, now, mode); return R ? { code: await makeShare(env, null, "guest|" + body.guest.seed + (mode === "clock" ? "" : `|${mode}|${stageOf(R)}`), { kind: "score", ...shotOf(R) }, now) } : { error: "round" }; }
  const row = await env.DB.prepare("SELECT state FROM binders WHERE sub_id = ?1").bind(sub).first(), S = row && JSON.parse(row.state); if (!S) return { error: "none" }; await nickFor(env, sub);
  if (body.kind === "score") { const T = S.shot; return T && T.score ? { code: await makeShare(env, sub, `${sub}|${T.seed}`, { kind: "score", score: T.score, top: T.top, ot: T.ot, ...(T.mode && { mode: T.mode, lev: T.lev, ...(T.day && { day: T.day }) }) }, now) } : { error: "none" }; } // the last round the server replayed, never a number from the page
  if (body.kind === "binder") { const B = [S.cur, ...S.shelf].find(b => b.season === body.season) || S.cur, D = binderSum(B); return ownedCount(B) ? { code: await makeShare(env, sub, `${sub}|binder|${B.season}|${D.own.join(".")}|${D.foils}|${D.tales}`, { kind: "binder", ...D }, now) } : { error: "none" }; } // the counts as they are now: the link keeps them
  const item = String(body.item), all = [S.cur, ...S.shelf], foil = body.foil === true, has = /^[a-z0-9]+-secret$/.test(item) ? all.some(B => B.secret && secretOf(B.season) === item) : all.some(B => Object.hasOwn(B.cards, item) && B.cards[item].n > 0 && (!foil || B.cards[item].f > 0)); // only a card they have
  return has ? { code: await makeShare(env, sub, `${sub}|${item}${foil ? "|foil" : ""}`, { kind: "card", item, foil }, now) } : { error: "none" };
}
async function readShare(env, code) { const r = CODE.test(code) ? await env.DB.prepare("SELECT s.data, s.sub_id IS NOT NULL AS reader, n.nick FROM shares s LEFT JOIN nicks n ON n.sub_id = s.sub_id WHERE s.code = ?1").bind(code).first() : null; return r ? { ...JSON.parse(r.data), name: r.nick || (r.reader ? "New reader" : ""), reader: !!r.reader } : null; }
/* The friend pack. A new binder remembers the link it came from. Its first pack brings a bonus pack to both players, if the link's owner hasn't had one this week. */
const FRIEND = "friend-";
async function cameFrom(env, sub, code) { if (!CODE.test(code)) return; // only when the binder is made, so a binder counts once, and nobody's own link works for them
  await env.DB.prepare("INSERT INTO friends (friend_id, sub_id, code) SELECT ?1, s.sub_id, s.code FROM shares s JOIN binders b ON b.sub_id = s.sub_id WHERE s.code = ?2 AND s.sub_id <> ?1 ON CONFLICT(friend_id) DO NOTHING").bind(sub, code).run(); }
async function friendPack(env, sub, day, now) { // the week is unique for each owner, so two friends at the same moment still make one
  const w = await env.DB.prepare("UPDATE OR IGNORE friends SET week = ?2, paid_at = ?3 WHERE friend_id = ?1 AND week IS NULL").bind(sub, weekOf(day), new Date(now).toISOString()).run(); if (!w.meta.changes) return null;
  const f = await env.DB.prepare("SELECT f.sub_id, n.nick FROM friends f LEFT JOIN nicks n ON n.sub_id = f.sub_id WHERE f.friend_id = ?1").bind(sub).first();
  await env.DB.prepare("INSERT INTO gifts (sub_id, packs, tales, rid, sent_at) VALUES (?1, ?2, 0, ?3, ?4)").bind(f.sub_id, CONFIG.SHARE.friend, FRIEND + newSeed(), new Date(now).toISOString()).run();
  return { type: "friend", name: f.nick || "a reader" };
}
const quietly = async (what, p) => { try { return await p(); } catch (e) { console.error(what, e && e.message); return null; } }; // sharing never stands in the way of a binder or a pack
/* The page behind a link. X and other apps read the picture's address from it; people see the picture and a Play button. */
const inBinder = s => s.own.join("").split("1").length - 1;
const shareWords = s => s.kind === "binder" ? { title: `${theirs(s.name || "A reader")} ${CONFIG.GAME_NAME} binder is ${fullness(inBinder(s))}% full`, about: `${inBinder(s)} of ${CARD_IDS.length} cards collected in ${CONFIG.GAME_NAME}, a free collecting game from Tome Collective.`, ask: "Open a free pack every day and fill a binder of your own.", go: "" }
  : s.kind === "card" ? { title: `${s.name} ${rarityOf(s.item) === "secret" ? "earned" : "pulled"} ${titleOf(s.item)}`, about: `${tierOf(s.item, s.foil)} card in ${CONFIG.GAME_NAME}, a free collecting game from Tome Collective.`, ask: "Open a free pack every day and fill a binder of your own.", go: "" }
  : s.mode === "survival" ? { title: `${s.name || PLAYER} ${s.lev > SURVIVAL.stages ? `cleared all ${SURVIVAL.stages} stages` : `reached stage ${s.lev}`} in ${CONFIG.GAME} ${MODES.survival}`, about: `${s.day ? "Everyone gets the same run each day. " : ""}${CONFIG.GAME} is a free arcade game from Tome Collective.`, ask: "Every stage has its own twist, and three misses in one stage end the run. See how far you get.", go: "#survival" }
  : { title: `${s.name || PLAYER} scored ${num3(s.score)} on ${CONFIG.GAME}`, about: `${CONFIG.GAME} is a free arcade game from Tome Collective.`, ask: "Catch the basketballs, beat the clock and see how you do.", go: "#play" };
function sharePage(s, code, origin) {
  const w = shareWords(s), t = esc(w.title), at = `${origin}/s/${code}`, tag = (k, v) => `<meta ${k.startsWith("og:") ? "property" : "name"}="${k}" content="${esc(v)}">`;
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${t}</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#05070a">
${[["twitter:card", "summary_large_image"], ["twitter:title", w.title], ["twitter:description", w.about], ["twitter:image", at + ".png"], ["twitter:image:alt", w.title], ["og:type", "website"], ["og:site_name", "Tome Collective"], ["og:title", w.title], ["og:description", w.about], ["og:url", at], ["og:image", at + ".png"], ["og:image:type", "image/png"], ["og:image:width", "1200"], ["og:image:height", "600"], ["og:image:alt", w.title], ["description", w.about]].map(a => tag(...a)).join("\n")}
<style>@font-face{font-family:"Titan One";src:url(/share/f1.woff2)}@font-face{font-family:Fredoka;font-weight:400 700;src:url(/share/f2.woff2)}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:20px;padding:24px 16px;background:radial-gradient(circle at 50% 20%,#0f4a38,#071b15 55%,#05070a);color:#fff;font:500 18px/1.45 Fredoka,system-ui,sans-serif;text-align:center}img{width:min(100%,760px);height:auto;aspect-ratio:2;border-radius:20px;background:#0a1512;box-shadow:0 18px 50px #0009}h1{font:400 clamp(25px,6vw,38px)/1.12 "Titan One",system-ui,sans-serif;margin:4px 0 0;max-width:22ch;overflow-wrap:anywhere}p{margin:0;max-width:40ch}a.go{font:400 23px/1 "Titan One",system-ui,sans-serif;color:#10231c;background:#FFC93C;border-radius:99px;padding:18px 38px;text-decoration:none}a:focus-visible{outline:4px solid #fff;outline-offset:3px}.by{font-size:15px;color:#b9d8cb}.by a{color:inherit}</style></head>
<body><img src="/s/${code}.png" width="1200" height="600" alt="${t}"><h1>${t}</h1><p>${esc(w.ask)}</p><a class="go" href="/${s.reader ? "?from=" + code : ""}${w.go}">Play free</a><p class="by">${CONFIG.GAME_NAME} and ${CONFIG.GAME} are free games from <a href="${CONFIG.HOME_URL}">Tome Collective</a>, just for fun.</p></body></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
}
const drawn = new Map(); // the last few pictures, so an app that asks twice doesn't draw twice
async function openShare(request, env, path, paint) {
  const url = new URL(request.url), m = /^\/s\/([0-9A-Za-z]{10})(\.png)?$/.exec(path), s = m && await readShare(env, m[1]); if (!s) return Response.redirect(url.origin + "/", 302);
  if (!m[2]) return sharePage(s, m[1], url.origin);
  const head = { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" }, key = m[1] + s.name; let png = drawn.get(key);
  if (!png) { if (env.LIMITER) { const r = await quietly("limit:", () => env.LIMITER.limit({ key: "pic " + (request.headers.get("CF-Connecting-IP") || "none") })); if (r && !r.success) return new Response("Try again in a minute", { status: 429 }); }
    try { png = await paint(s); } catch (e) { console.error("picture:", e && e.message); return Response.redirect(url.origin + `/share/${s.kind === "score" ? "score" : "card"}.png`, 302); } // a plain picture of the game instead
    if (drawn.size >= 24) drawn.delete(drawn.keys().next().value); drawn.set(key, png); }
  return new Response(request.method === "HEAD" ? null : png, { headers: head });
}
const PATHS = ["me", "open", "swap", "start", "finish", "board", "nick", "guest", "admin", "share"].map(p => "/api/" + p);

async function handleApi(request, env, path) {
  if (request.method !== "POST") return reply({ error: "method" }, 405);
  if (!PATHS.includes(path)) return reply({ error: "path" }, 404);
  if (env.LIMITER) { try { const r = await env.LIMITER.limit({ key: request.headers.get("CF-Connecting-IP") || "none" }); if (!r.success) return reply({ error: "slow" }, 429); } catch {} }
  const now = Date.now(), day = dayKey(now), sub = subId(request.headers.get("X-Tome-Sub"));
  if (path === "/api/board" && !sub) return reply({ now, ...await boards(env, day, null) }); // anyone may look
  if (path === "/api/guest") return reply({ now, day, seed: await guestSeed(env, now) });
  if (!sub && path !== "/api/share") return reply({ error: "who" }, 401);
  const text = await request.text(); if (text.length > 250000) return reply({ error: "big" }, 413);
  let body; try { body = JSON.parse(text || "{}") || {}; } catch { return reply({ error: "json" }, 400); }
  if (!sub) { const r = await shareFor(env, null, body, now); return reply({ now, ...r }, r.error ? 400 : 200); } // a guest's round, checked by its signed seed
  const who = await whoIs(sub, env);
  if (who.error) { console.error("binder check:", who.error); return reply({ error: "busy" }, 503); }
  if (!who.known) return reply({ error: "who" }, 401);
  if (path === "/api/board") return reply({ now, ...await boards(env, day, sub) });
  if (path === "/api/nick") { // no name in the request: a new made-up one
    const t = body.name === undefined ? { name: await nickFor(env, sub, true) } : await setName(env, sub, body.name); if (t.error) return reply({ error: t.error }, 400);
    return reply({ now, nick: t.name, ...await boards(env, day, sub) }); }
  if (path === "/api/admin") return await isAdmin(env, sub) ? reply(await adminDesk(env, sub, body, now)) : reply({ error: "path" }, 404);
  if (path === "/api/share") { const r = await shareFor(env, sub, body, now); return reply({ now, ...r }, r.error ? 400 : 200); }
  let friend = null;
  const G = path === "/api/me" ? await guestRound(env, body.guest, now) : null;
  for (let go = 0; go < 6; go++) { // two devices at once: the second one re-reads and tries again, so nothing happens twice
    const row = await env.DB.prepare("SELECT state, ver FROM binders WHERE sub_id = ?1").bind(sub).first();
    let write = !row, result = null, seed = null, played = null, moved = 0; const S = row ? JSON.parse(row.state) : freshState(day);
    if (moveCards(S)) write = true; if (newRules(S)) write = true;
    const live = S.live && now - S.live.at < 36e5 && (S.live.day === day || dayKey(now - LATE) === S.live.day) ? S.live : null; // the round being played
    if (path === "/api/finish" && live && body.seed === live.seed) { // replay it: the score is worked out here, never sent by the page
      const R = replay(live.seed, body.moves, live.day), quick = R && R.t / HOOP.tps * 1000 > now - live.at + 3000; // longer than the time that has passed
      if (!R || quick) return reply({ error: "round" }, 400);
      result = roundSum(R); played = [live.day, "clock", R.ot, R]; S.shot = { seed: live.seed, ...shotOf(R) };
      if (S.today.d === live.day) result.up = endRound(S, R.score);
      else if (R.score) { const k = weekOf(live.day), w = k === S.week.k ? S.week : (S.due = S.due || freshWeek(k)); w.days[live.day] = Math.max(w.days[live.day] || 0, R.score); if (live.day >= CONFIG.DAILY.clockFrom) { S.dayDue = S.dayDue || freshDaily(live.day); if (S.dayDue.d === live.day) S.dayDue.round = w.days[live.day]; } }
      if (live.day !== day && live.first) S.held++; // finished just after midnight: that day's pack is kept for them
      if (R.score) await keepBest(env, sub, live.day, R.score);
      S.live = null; write = true;
    }
    if (S.run && S.run.d !== day && S.run.d !== dayKey(now - LATE)) { S.run = null; write = true; } // yesterday's run is over, once a stage begun before midnight has had time to come in
    const run = S.run; if (path === "/api/finish" && run && run.at && body.id === run.id && body.stage === run.lev) { // one stage of the daily run
      const R = replay(await daySeed(env, run.d), body.moves, run.d, "survival", run); if (!R || R.t / HOOP.tps * 1000 > now - run.at + 3000) return reply({ error: "round" }, 400);
      result = { ...roundSum(R), ...endStage(S, R) }; played = [run.d, "survival", run.lev + 1, R]; S.shot = { seed: `${run.id}.${stageOf(R)}.${R.score}`, ...shotOf(R), day: run.d }; await quietly("survival:", () => keepDay(env, sub, run.d, stageOf(R), R.score, now)); write = true;
    }
    if ((!row || path === "/api/me") && await openGifts(env, S, sub, !row)) write = true;
    const roll = rollTo(S, day); write = write || roll.changed; S.subscriber = who.extra;
    if (G) { endRound(S, G.score); moved = G.score; await keepBest(env, sub, day, G.score); write = true; }
    if (S.dayDue && dayKey(now - LATE) > S.dayDue.d) { const D = S.dayDue, b = D.best ? await quietly("survival place:", () => boardFor(env, D.d, sub, true)) : { mine: [] }; if (b) { settleDay(S, b.mine[0] ? { place: b.mine[0].place, of: b.of } : null, D.round ? (await clockDay(env, D.d, sub)).mine : null); write = true; } }
    if (S.due && weekOf(dayKey(now - LATE)) > S.due.k) { const b = await boardFor(env, S.due.k, sub); settleWeek(S, b.mine[0] ? { place: b.mine[0].place, of: b.of, score: b.mine[0].score } : null); write = true; }
    const rid = /^[\w-]{8,40}$/.test(body.rid) ? body.rid : "", again = rid && S.sent && S.sent.rid === rid; // the reply got lost and the page asked again: same cards, nothing opened twice
    if (again) result = S.sent.result;
    if (path === "/api/open" && !again) { result = PACKS.includes(body.kind) ? openPack(S, body.kind, secureRandom) : null; write = write || !!result; }
    if (path === "/api/swap" && !again) { result = RARITIES.includes(body.rarity) ? exchange(S, body.rarity, secureRandom) : null; write = write || !!result; }
    if (path === "/api/open" && result && !again && S.stats.packs === 1 && CONFIG.SHARE.friend) { friend = friend || await quietly("friend:", () => friendPack(env, sub, day, now)); if (friend) { S.held += CONFIG.SHARE.friend; result.rewards.push(friend); } }
    if ((path === "/api/open" || path === "/api/swap") && result && !again && rid) S.sent = { rid, result };
    if (path === "/api/start" && body.mode !== "survival") { seed = newSeed(); S.live = { day, at: now, seed, first: !S.today.round.n }; write = true; }
    if (path === "/api/start" && body.mode === "survival" && !survivalOpen(day)) return reply({ error: "round" }, 400);
    if (path === "/api/start" && body.mode === "survival") { const at = runNow(S), soon = at && at.at && !at.again && now - at.at < AGAIN; // soon: the reply got lost, or the page closed right away, so the same stage may start once more
      if (soon) { at.again = true; at.at = now; seed = true; } else if (at && !at.at && body.next === true) { at.at = now; seed = true; } // the next stage of a run that was waiting
      else if (body.next === true) { if (at) { S.run = null; write = true; } } // left in the middle of a stage: that run is over
      else if (startRun(S, newSeed(), now)) seed = true;
      if (seed) { seed = await daySeed(env, day); write = true; } }
    if (path === "/api/me" && body.saw) { const news = body.saw === "gift" ? S.gave : body.saw === "day" ? S.dayLast : S.last; if (news) { news.seen = true; write = true; } }
    if (write) {
      const s = JSON.stringify(S), at = new Date(now).toISOString();
      const w = row ? await env.DB.prepare("UPDATE binders SET state = ?2, ver = ver + 1, updated_at = ?3 WHERE sub_id = ?1 AND ver = ?4").bind(sub, s, at, row.ver).run()
        : await env.DB.prepare("INSERT INTO binders (sub_id, state, ver, created_at, updated_at) VALUES (?1, ?2, 1, ?3, ?3) ON CONFLICT(sub_id) DO NOTHING").bind(sub, s, at).run();
      if (!w.meta.changes) continue;
      if (!row && body.from && who.active) await quietly("from:", () => cameFrom(env, sub, String(body.from)));
    }
    const { sent, live: open, gift, shot, ...state } = S, out = { now, state, result, moved, newSeason: roll.newSeason, seed, day };
    if (path === "/api/me" || path === "/api/finish" || path === "/api/start") { out.nick = await nickFor(env, sub); Object.assign(out, await boards(env, day, sub)); }
    if (path === "/api/me") out.admin = await isAdmin(env, sub);
    if (played) await quietly("totals:", () => tally(env, ...played));
    return reply(out);
  }
  return reply({ error: "busy" }, 503);
}
async function serve(request, env, paint) {
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/")) { try { return await handleApi(request, env, path); } catch (e) { console.error("binder:", e && e.message); return reply({ error: "busy" }, 503); } }
  if (path.startsWith("/s/")) { try { return await openShare(request, env, path, paint); } catch (e) { console.error("share:", e && e.message); return new Response("Try again in a moment", { status: 503 }); } }
  return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
}
export default { fetch: (request, env) => serve(request, env, async () => { throw new Error("no painter"); }) }; // worker/index.mjs adds the painter
export { serve, posterSVG, subId, freshState, openPack, rollTo, addDays, CARD_IDS, HOOP, newRound, stepRound, newMoves, noteMove, packMoves, replay, weekOf };
