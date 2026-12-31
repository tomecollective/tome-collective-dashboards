// Built from src/ by build.py. Don't edit by hand.
/* ============================================================
   DAILY PACK SETTINGS: change anything here, nothing else needs editing.
   After changing RATES, EXCHANGE or CARDS_PER_PACK, re-run test/simulate.mjs
   to see how long the binder takes to fill.
   ============================================================ */
const CONFIG = {
  GAME_NAME: "Playbook",     // working name
  NAME_IDEAS: ["Playbook", "Full Court Press", "Rebound", "Hardcover Hoops", "Bookmarked"], // the test tools flip through these
  CARDS_PER_PACK: 5,
  // Pull rates per card, in percent. They must add up to 100.
  RATES: { base: 55, uncommon: 27, rare: 13, legendary: 5 },
  // Spares of one rarity needed for a one-card pack of the same rarity. The card is random, so it may be another spare.
  EXCHANGE: { base: 10, uncommon: 5, rare: 2, legendary: 1 },
  SUBSCRIBER_EXTRA_PACK: true, // for paid subscribers
  TIME_ZONE: "America/Chicago", // a new day starts at midnight here
  FIRST_SEASON: "2027-Q1",    // days before this quarter count toward it (a preseason)
  // Day streaks. Rewards are in the game only.
  STREAK: { foil: 3, foilRepeats: true, secret: 7, goldBack: 30 },
  // The two games and the weekly leaderboards. How each game plays is in src/round.js.
  GAME_NAMES: { hoop: "Buckets", book: "Page Turner" },
  BOARD: { countDays: 5, show: 25, packs: [{ to: 3, n: 3 }, { to: 10, n: 2 }, { to: 25, n: 1 }] }, // best five days of the week count; bonus packs by place
  // Accounts (live site only). Where "Log in" sends people: the Tome page whose Play button carries their subscription.
  ACCOUNTS: false,            // build.py turns this on for the live site
  LOGIN_URL: "https://read.tomecollective.com/p/daily-pack",
  JOIN_URL: "https://read.tomecollective.com/subscribe",
  SHOW_TEST_TOOLS: true,      // set to false (or delete the marked block) before this goes public
};
const RARITIES = ["base", "uncommon", "rare", "legendary"];
const RARITY = {
  base:      { label: "Base",       color: "#F4E3B5", pips: 1 },
  uncommon:  { label: "Uncommon",   color: "#4FD6A0", pips: 2 },
  rare:      { label: "Rare",       color: "#9C8BFF", pips: 3 },
  legendary: { label: "Legendary", color: "#FFB515", pips: 4 },
};
/* The 30 cards. The card shows only the city; "what" is a note for us and never appears on the page.
   a = main color, b = light color, c and d = accents, bg and bg2 = card backgrounds.
   hr shifts the rare coloring around the color wheel (allC: accents too).            */
const CAST = [
  // Northeast
  { id:"bos", city:"Boston",        what:"four-leaf clover",  a:"#4DB65C", b:"#9BE08A", c:"#FFD23F", d:"#2F7F45", bg:"#FFC1CF", bg2:"#BFE3FF", hr:130 },
  { id:"bkn", city:"Brooklyn",      what:"hoop and net",      a:"#FFFFFF", b:"#D9EEF5", c:"#F2673A", d:"#5C7FA8", bg:"#A8E6C1", bg2:"#FFC2D4", hr:-60, allC:true },
  { id:"nyc", city:"New York",      what:"big apple",         a:"#E9454B", b:"#FF9C93", c:"#58B948", d:"#7A4A24", bg:"#BDEBD6", bg2:"#FFE08A", hr:-90 },
  { id:"phi", city:"Philadelphia",  what:"cracked bell",      a:"#C9853C", b:"#F3C77F", c:"#8A5A2C", d:"#7A4A24", bg:"#7FE0D0", bg2:"#FFB59E", hr:200 },
  { id:"tor", city:"Toronto",       what:"small dinosaur",    a:"#5DB85A", b:"#D9F0A3", c:"#F29A3A", d:"#2F7F45", bg:"#FFCF7A", bg2:"#B7D7FF", hr:80 },
  // Great Lakes
  { id:"chi", city:"Chicago",       what:"bull",              a:"#8A5638", b:"#F1DDBF", c:"#FFC93C", d:"#4A2D20", bg:"#A9DDF3", bg2:"#FFD98A", hr:-120 },
  { id:"cle", city:"Cleveland",     what:"plumed hat and swords", a:"#7C5AA6", b:"#B79BD8", c:"#FF7E9D", d:"#C9D6DB", bg:"#FFE08A", bg2:"#A5EBC3", hr:-90 },
  { id:"det", city:"Detroit",       what:"muscle car",        a:"#FF8A2A", b:"#FFE0B0", c:"#FFF3B0", d:"#C9D6DB", bg:"#B9A4F5", bg2:"#A5EBC3", hr:-90 },
  { id:"ind", city:"Indiana",       what:"race car",          a:"#E8505B", b:"#FFFFFF", c:"#3CC2B5", d:"#C9D6DB", bg:"#BDE58C", bg2:"#FFD0A0", hr:-70 },
  { id:"mke", city:"Milwaukee",     what:"stag",              a:"#B97745", b:"#F7DDB8", c:"#8C5A35", d:"#5B3A26", bg:"#9AD4F0", bg2:"#F9C4D8", hr:-110 },
  // Southeast
  { id:"atl", city:"Atlanta",       what:"hawk",              a:"#A9623A", b:"#F6DFC0", c:"#FFC93C", d:"#6B3A24", bg:"#A6E3E9", bg2:"#D6C2FF", hr:-120 },
  { id:"clt", city:"Charlotte",     what:"hornet",            a:"#FFC933", b:"#E8F7FF", c:"#4A3427", d:"#FF9A2E", bg:"#FFB9C9", bg2:"#B8E8A0", hr:-65, metal:"platinum" },
  { id:"mia", city:"Miami",         what:"flame",             a:"#FF6B3D", b:"#FFD84D", c:"#FFA02E", d:"#FFF3B8", bg:"#8FE3E0", bg2:"#D6C2FF", hr:160, allC:true },
  { id:"orl", city:"Orlando",       what:"top hat and wand",         a:"#5A3F7E", b:"#FFFFFF", c:"#FF6F9C", d:"#FFD94A", bg:"#A5E8C8", bg2:"#FFD9A0", hr:70 },
  { id:"dcx", city:"Washington",    what:"wizard hat",        a:"#5B63C9", b:"#A9B0F5", c:"#FFD94A", d:"#FF9CC2", bg:"#FFC98F", bg2:"#BFEFD8", hr:80 },
  // Mountains and north
  { id:"den", city:"Denver",        what:"gold nugget",       a:"#FFC02E", b:"#FFE98F", c:"#E8960F", d:"#9A5B34", bg:"#C9B0F2", bg2:"#9DE5C8", hr:250, allC:true, metal:"platinum" },
  { id:"msp", city:"Minnesota",     what:"wolf on a log",     a:"#8E99A8", b:"#FFFFFF", c:"#A8683C", d:"#5D6675", bg:"#FFCF7A", bg2:"#FFB9CF", hr:60, keepB:true },
  { id:"okc", city:"Oklahoma City", what:"storm cloud",       a:"#8C86A8", b:"#C9C4DE", c:"#FFE04A", d:"#7CC7E8", bg:"#A8EBC8", bg2:"#FFC2B0", hr:-70 },
  { id:"pdx", city:"Portland",      what:"trail sign", a:"#B9793F", b:"#E9B878", c:"#FFD94A", d:"#4E8F5B", bg:"#A9D9F5", bg2:"#FFD0B0", hr:170 },
  { id:"slc", city:"Utah",          what:"saxophone",         a:"#FFB93B", b:"#FFE59A", c:"#FFFFFF", d:"#C67A14", bg:"#FF9F90", bg2:"#BFE3FF", hr:150, metal:"platinum" },
  // West coast
  { id:"sfo", city:"Bay Area",      what:"warrior helmet",    a:"#C9A063", b:"#F2DCA6", c:"#EF5B5B", d:"#8B6A3A", bg:"#F5B5D8", bg2:"#A9E6DC", hr:170 },
  { id:"lax", city:"Los Angeles",   what:"clipper ship",      a:"#A5623A", b:"#FFF8E4", c:"#3FA6C9", d:"#7A4A24", bg:"#FFDF7E", bg2:"#FFB9A8", hr:180, keepB:true },
  { id:"hwd", city:"Los Angeles",   what:"lake with a canoe", a:"#38AFC4", b:"#A6E9EE", c:"#E9573F", d:"#3F9A63", bg:"#FFC3A0", bg2:"#D3EE9A", hr:140 },
  { id:"phx", city:"Phoenix",       what:"sun and cactus",    a:"#FFC933", b:"#FFE98F", c:"#FF9A2E", d:"#3F9F74", bg:"#8FD8F0", bg2:"#FFC0B8", hr:-70, metal:"platinum" },
  { id:"sac", city:"Sacramento",    what:"crown",             a:"#FFC93C", b:"#FFE98F", c:"#E8505B", d:"#35A98F", bg:"#9DDDE8", bg2:"#FFC4B8", hr:110, metal:"platinum" },
  // Southwest
  { id:"dal", city:"Dallas",        what:"wild horse",        a:"#C98A52", b:"#F4D2A5", c:"#5B3A26", d:"#3E291D", bg:"#A9E6DC", bg2:"#FFD27F", hr:-120 },
  { id:"hou", city:"Houston",       what:"rocket",            a:"#F7F7F2", b:"#CFE3EA", c:"#F2803A", d:"#3CB9C9", bg:"#B7A5F2", bg2:"#C5EF95", hr:150, allC:true },
  { id:"mem", city:"Memphis",       what:"grizzly bear",      a:"#8F5A34", b:"#E3B98A", c:"#FFFFFF", d:"#5A3620", bg:"#C8EC8A", bg2:"#FFC98F", hr:255 },
  { id:"nol", city:"New Orleans",   what:"pelican",           a:"#FFFFFF", b:"#D5DEE6", c:"#FF9A2E", d:"#5F6B7A", bg:"#FFB9DD", bg2:"#A9E6DC", hr:150, allC:true, keepB:true },
  { id:"sat", city:"San Antonio",   what:"cowboy boot and spur",     a:"#B26A3C", b:"#E8B27A", c:"#C9D6DB", d:"#6E3F22", bg:"#9BE3D3", bg2:"#FFD98A", hr:160 },
];
CAST.sort((x, y) => x.city < y.city ? -1 : x.city > y.city ? 1 : 0); // the binder and the card numbers run from A to Z
const SECRET = { id:"tome", city:"Tome Collective", a:"#0D7959", b:"#FEFFEF", c:"#FFB515", d:"#16232B" };
/* ---------- Game rules. No drawing here, so the tests can run this file by itself. ---------- */
const CARD_IDS = CAST.flatMap(c => RARITIES.map(r => c.id + "-" + r));
const castById = Object.fromEntries(CAST.map(c => [c.id, c]));
const rarityOf = id => id.split("-")[1];
const cardNo = id => { const [c, r] = id.split("-"); return RARITIES.indexOf(r) * CAST.length + CAST.findIndex(x => x.id === c) + 1; };

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: CONFIG.TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const dayKey = ms => { const p = Object.fromEntries(dayFmt.formatToParts(ms).map(x => [x.type, x.value])); return p.year + "-" + p.month + "-" + p.day; };
const addDays = (key, n) => new Date(Date.parse(key + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
function msToNextDay(now) { // finds the next midnight in the game's time zone, clock changes included
  const k = dayKey(now); let lo = 0, hi = 26 * 36e5;
  while (hi - lo > 1000) { const m = (lo + hi) / 2; dayKey(now + m) === k ? lo = m : hi = m; }
  return hi;
}
const quarterOf = key => { const q = key.slice(0, 4) + "-Q" + Math.ceil(+key.slice(5, 7) / 3); return q < CONFIG.FIRST_SEASON ? CONFIG.FIRST_SEASON : q; };
const qIndex = q => +q.slice(0, 4) * 4 + +q.slice(6) - 1;
const seasonInfo = q => ({ key: q, no: qIndex(q) - qIndex(CONFIG.FIRST_SEASON) + 1, name: ["Winter", "Spring", "Summer", "Fall"][+q.slice(6) - 1] + " " + q.slice(0, 4), mood: +q.slice(6) - 1 });
const seasonEnd = q => { const n = +q.slice(6), y = +q.slice(0, 4); const next = n === 4 ? (y + 1) + "-01-01" : y + "-" + String(n * 3 + 1).padStart(2, "0") + "-01"; return addDays(next, -1); };

const freshBinder = season => ({ season, cards: {}, secret: false });
const freshRound = () => ({ starts: 0, done: false, score: 0 });
const freshDay = d => ({ d, opened: { daily: false, subscriber: false, hoop: false, book: false }, rounds: { hoop: freshRound(), book: freshRound() } });
const weekOf = day => addDays(day, -((new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7)); // the Monday
const freshWeek = k => ({ k, hoop: {}, book: {} }); // each game's scores by day
const freshState = day => ({ v: 1, offset: 0, subscriber: false, sound: false, cur: freshBinder(quarterOf(day)), shelf: [],
  streak: { n: 0, last: "", best: 0 }, goldBack: false, today: freshDay(day), week: freshWeek(weekOf(day)), due: null, held: 0, last: null, stats: { packs: 0, best: { hoop: 0, book: 0 } } });
function mend(S) { // saves from before the leaderboard
  if (!S.today.rounds) S.today = { ...freshDay(S.today.d), opened: { ...freshDay("").opened, daily: !!S.today.opened.daily, subscriber: !!S.today.opened.subscriber } };
  if (!S.week || !S.week.hoop) S.week = freshWeek(weekOf(S.today.d)); S.due = S.due && S.due.hoop ? S.due : null; S.held = S.held || 0; S.last = S.last || null; if (!S.stats.best) S.stats = { packs: S.stats.packs, best: { hoop: 0, book: 0 } }; return S;
}

/* Moves the save to `day`: new packs each day, a new binder each season. */
function rollTo(S, day) {
  let changed = false, newSeason = false;
  if (S.today.d !== day) { S.today = freshDay(day); changed = true; }
  const k = weekOf(day); if (k !== S.week.k) { if (weekTotal(S.week, "hoop") || weekTotal(S.week, "book")) S.due = S.week; S.week = freshWeek(k); changed = true; } // due: a finished week whose place isn't settled yet
  const q = quarterOf(day);
  if (q !== S.cur.season) {
    if (Object.keys(S.cur.cards).length || S.cur.secret) { S.shelf.unshift(S.cur); newSeason = true; }
    S.cur = freshBinder(q); changed = true;
  }
  return { changed, newSeason };
}
const liveStreak = S => S.streak.last && daysBetween(S.streak.last, S.today.d) <= 1 ? S.streak.n : 0;
const packReady = (S, k) => !S.today.opened[k] && (k === "daily" || (k === "subscriber" && CONFIG.SUBSCRIBER_EXTRA_PACK && S.subscriber) || ((k === "hoop" || k === "book") && S.today.rounds[k].done)) || (k === "held" && S.held > 0);
const packsReady = S => ["daily", "subscriber", "hoop", "book", "held"].filter(k => packReady(S, k));

function rollRarity(rnd) { let x = rnd() * 100; for (const r of RARITIES) { x -= CONFIG.RATES[r]; if (x < 0) return r; } return "base"; }
const rollCard = rnd => { const r = rollRarity(rnd); return CAST[Math.floor(rnd() * CAST.length)].id + "-" + r; };
const give = (S, id) => { const c = S.cur.cards[id] || (S.cur.cards[id] = { n: 0 }); c.n++; return c.n === 1; };

/* True once per season, on the pack that completes the binder. */
const justFilled = S => { if (S.cur.toldFull || ownedCount(S.cur) < CARD_IDS.length) return false; S.cur.toldFull = true; return true; };
/* Opens a pack: cards go in the binder at once, so closing the page mid-reveal loses nothing. */
function openPack(S, kind, rnd = Math.random) {
  if (!packReady(S, kind)) return null;
  if (kind === "held") S.held--; else S.today.opened[kind] = true; S.stats.packs++;
  const cards = Array.from({ length: CONFIG.CARDS_PER_PACK }, () => { const id = rollCard(rnd); return { id, isNew: give(S, id), foil: false }; });
  const rewards = [];
  if (kind === "daily") {
    const K = CONFIG.STREAK, day = S.today.d;
    S.streak.n = S.streak.last && daysBetween(S.streak.last, day) === 1 ? S.streak.n + 1 : 1;
    S.streak.last = day; S.streak.best = Math.max(S.streak.best, S.streak.n);
    const n = S.streak.n;
    if (n === K.foil || (K.foilRepeats && n % K.foil === 0)) {
      const best = cards.slice().sort((a, b) => RARITIES.indexOf(rarityOf(b.id)) - RARITIES.indexOf(rarityOf(a.id)))
        .find(c => !S.cur.cards[c.id].f);
      if (best) { best.foil = true; S.cur.cards[best.id].f = 1; rewards.push({ type: "foil", id: best.id, n }); }
    }
    if (n >= K.secret && !S.cur.secret) { S.cur.secret = true; rewards.push({ type: "secret", n }); }
    if (n >= K.goldBack && !S.goldBack) { S.goldBack = true; rewards.push({ type: "goldBack", n }); }
  }
  return { kind, cards, rewards, full: justFilled(S) };
}
/* One counted round of each game a day. A page that closed halfway gets one more start; after that the day's pack is still given. */
function startRound(S, g) { const r = S.today.rounds[g]; if (r.done) return false; if (r.starts >= 2) { r.done = true; return false; } r.starts++; return true; }
function endRound(S, g, sum) { const r = S.today.rounds[g]; if (r.done || !r.starts) return false; r.done = true; r.score = sum.score; if (sum.score) S.week[g][S.today.d] = sum.score; S.stats.best[g] = Math.max(S.stats.best[g], sum.score); return true; }
const weekTotal = (w, g) => Object.values(w[g]).sort((a, b) => b - a).slice(0, CONFIG.BOARD.countDays).reduce((x, n) => x + n, 0);
const boardPacks = place => (CONFIG.BOARD.packs.find(p => place && place <= p.to) || { n: 0 }).n;
function settleWeek(S, at) { // at: { hoop: { place, of }, book: { place, of } }. The better finish of the two counts.
  const g = ["hoop", "book"].filter(x => at[x] && at[x].place).sort((a, b) => at[a].place - at[b].place)[0], n = g ? boardPacks(at[g].place) : 0;
  S.last = { k: S.due.k, game: g || "hoop", place: g ? at[g].place : 0, of: g ? at[g].of : 0, total: g ? weekTotal(S.due, g) : 0, packs: n, seen: false }; S.held += n; S.due = null;
}
const idsOf = r => CAST.map(c => c.id + "-" + r);
const sparesOf = (B, r) => idsOf(r).reduce((s, id) => s + Math.max(0, (B.cards[id]?.n || 0) - 1), 0);
const missingOf = (B, r) => idsOf(r).filter(id => !B.cards[id]);
const ownedCount = B => CARD_IDS.filter(id => B.cards[id]).length;
function spend(B, r, k) { // takes from the tallest pile first and never the last copy
  while (k--) { const id = idsOf(r).reduce((m, x) => (B.cards[x]?.n || 0) > (B.cards[m]?.n || 0) ? x : m); B.cards[id].n--; }
}
const canExchange = (S, r) => missingOf(S.cur, r).length > 0 && sparesOf(S.cur, r) >= CONFIG.EXCHANGE[r];
function exchange(S, r, rnd = Math.random) { // spares become a one-card pack: a random city in the same rarity
  if (!canExchange(S, r)) return null;
  spend(S.cur, r, CONFIG.EXCHANGE[r]); S.stats.packs++;
  const id = CAST[Math.floor(rnd() * CAST.length)].id + "-" + r, cards = [{ id, isNew: give(S, id), foil: false }];
  return { kind: r, single: true, rewards: [], cards, full: justFilled(S) };
}
/* ---------- The two games: "hoop" (Buckets, against the clock) and "book" (Page Turner, three bookmarks). Pure rules: the same seed and the same moves always give the same score,
   so the server can replay a round and check it. No sin or cos here: they can differ between browsers. ---------- */
const ROUND = { tps: 60, half: .14, speed: 1.9, line: .86, lives: 3, perPage: 10, longest: 60 * 240, pageBonus: 50 };
const HOOP = { half: .125, speed: 2.6, quarter: 15, quarters: 4, rush: 10, every: 50, more: 10, basket: 2, gold: 3, cost: { whistle: 1, brick: 2, ice: 0 }, freeze: 60 };
/* The pace of each stretch: ticks to fall, ticks between drops, and the share of whistles, bricks and ice. The last ten seconds and overtime share the fifth one. */
const PACE = [[142, 52, .14, 0, 0], [120, 45, .13, .08, 0], [101, 38, .12, .11, .06], [86, 32, .13, .14, .08], [68, 27, .14, .16, .09]];
const LAST = HOOP.quarter * HOOP.quarters * ROUND.tps; // when the fourth quarter ends
const quarterOf4 = R => R.t >= LAST ? 5 : 1 + Math.floor(R.t / (HOOP.quarter * ROUND.tps)); // 5 = overtime
const paceNo = R => R.t >= LAST - HOOP.rush * ROUND.tps ? 4 : quarterOf4(R) - 1;
const GAMES = ["hoop", "book"];
const seedNo = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function dice(R) { R.r = R.r + 0x6D2B79F5 | 0; let t = Math.imul(R.r ^ R.r >>> 15, 1 | R.r); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const newRound = (seed, g = "book") => ({ g, end: LAST, cold: 0, mark: HOOP.every, r: seedNo(seed) | 0, t: 0, x: .5, items: [], next: 40, last: { t: 0, x: .5 }, page: 1, inPage: 0, score: 0, streak: 0, top: 0, lives: ROUND.lives, caught: 0, clean: 0, over: false, ev: [] });
const timesOf = R => Math.min(5, 1 + Math.floor(R.streak / 5));
const swing = v => { v %= 2; return v < 1 ? 4 * v * (1 - v) : -4 * (v - 1) * (2 - v); };
const placeOf = (i, t) => { const u = (t - i.t0) / i.T, k = Math.min(u, 1); return { u, x: i.sx + (i.lx - i.sx) * k + (i.w ? i.w * swing(k * i.n) : 0), y: -.06 + (ROUND.line + .06) * (u * .6 + u * u * .4) }; };
function drop(R) {
  const p = R.page, q = dice(R), foul = p < 2 ? 0 : Math.min(.3, .1 + .03 * p), gap = Math.max(26, 68 - 5 * (p - 1));
  const k = q < .07 ? "gold" : q < .07 + foul ? "whistle" : "ball"; let T = Math.max(56, 166 - 13 * (p - 1)) * (k === "gold" ? .74 : 1), lx;
  if (k === "ball") {
    T = Math.max(T, R.last.t + gap * .75 - R.t); const land = R.t + T, reach = Math.min(.8, (land - R.last.t) / ROUND.tps * ROUND.speed * .6); // always possible to get there
    const d = .06 + dice(R) * Math.max(0, reach - .06); lx = R.last.x + (dice(R) < .5 ? -d : d); if (lx < .08) lx = .16 - lx; if (lx > .92) lx = 1.84 - lx; lx = Math.max(.08, Math.min(.92, lx)); R.last = { t: land, x: lx };
  } else if (k === "whistle") { const d = .26 + dice(R) * .2; lx = R.last.x + (R.last.x < .5 ? d : -d); } // lands beside a ball, never on it
  else lx = .1 + dice(R) * .8;
  const lean = p >= 2 && dice(R) < .6 ? (dice(R) - .5) * .7 : 0, sx = Math.max(.06, Math.min(.94, lx + lean)), w = p >= 4 && dice(R) < .45 ? .05 + dice(R) * .07 : 0;
  R.items.push({ k, t0: R.t, T, lx, sx, w: w * (lx < .2 || lx > .8 ? .5 : 1), n: 2 + Math.floor(dice(R) * 2) * 2, a: dice(R) * 6 - 3 });
  R.next = R.t + Math.round(gap * (.85 + dice(R) * .3) * (p >= 4 && dice(R) < .2 ? .55 : 1) * (k === "ball" ? 1 : .6));
}
function dropHoop(R) {
  const [fall, gap, w, b, c] = PACE[paceNo(R)], q = dice(R), k = q < .1 ? "gold" : q < .1 + w ? "whistle" : q < .1 + w + b ? "brick" : q < .1 + w + b + c ? "ice" : "ball", x = .1 + dice(R) * .8;
  let sx = x, T = fall * (.9 + dice(R) * .2); if (k === "gold") { sx = x < .5 ? Math.min(.96, x + .42 + dice(R) * .4) : Math.max(.04, x - .42 - dice(R) * .4); T *= .86; } // gold cuts across the court
  if (k === "brick") T *= .8; R.items.push({ k, t0: R.t, T, lx: x, sx, w: 0, n: 2, a: dice(R) * 6 - 3 }); R.next = R.t + Math.round(gap * (.85 + dice(R) * .3));
}
function stepHoop(R, want) {
  const q0 = quarterOf4(R); R.t++; R.ev = []; const m = HOOP.speed / ROUND.tps; if (R.cold > 0) R.cold--; else R.x += Math.max(-m, Math.min(m, want - R.x)); if (R.t >= R.next && R.t < R.end) dropHoop(R);
  for (const i of R.items) { if (i.done || placeOf(i, R.t).u < 1) continue; i.done = true; const good = i.k === "ball" || i.k === "gold"; if (Math.abs(i.lx - R.x) >= HOOP.half * (good ? 1 : .8)) { if (good) R.streak = 0; continue; } i.hit = true;
    if (!good) { const c = Math.min(R.score, HOOP.cost[i.k]); R.score -= c; R.streak = 0; if (i.k === "ice") R.cold = HOOP.freeze; R.ev.push({ k: i.k, x: i.lx, pts: -c, bad: true }); continue; }
    const pts = i.k === "gold" ? HOOP.gold : HOOP.basket; R.score += pts; R.caught++; R.streak++; R.top = Math.max(R.top, R.streak); R.ev.push({ k: i.k, x: i.lx, pts });
    if (R.score >= R.mark) { R.mark += HOOP.every; R.end += HOOP.more * ROUND.tps; R.ot = (R.ot || 0) + 1; R.ev.push({ k: "time" }); } }
  R.items = R.items.filter(i => !i.hit && R.t - i.t0 < i.T * 1.3); if (R.t >= R.end || R.t >= ROUND.longest) R.over = true; else if (quarterOf4(R) !== q0) R.ev.push({ k: "quarter", n: quarterOf4(R) }); else if (R.t === LAST - HOOP.rush * ROUND.tps) R.ev.push({ k: "rush" }); return R;
}
function stepRound(R, want) { // one sixtieth of a second
  if (R.over) return R; if (R.g === "hoop") return stepHoop(R, want); R.t++; R.ev = []; const m = ROUND.speed / ROUND.tps; R.x += Math.max(-m, Math.min(m, want - R.x));
  if (R.t >= R.next) drop(R);
  for (const i of R.items) { const { u, x } = placeOf(i, R.t); if (u < 1 || i.done) continue; const off = Math.abs(x - R.x);
    if (off < ROUND.half * (i.k === "whistle" ? .8 : 1)) { i.done = i.hit = true;
      if (i.k === "whistle") { R.lives--; R.streak = 0; R.ev.push({ k: "foul", x }); continue; }
      const clean = off < ROUND.half * .3, pts = ((i.k === "gold" ? 30 : 10) + (clean ? 5 : 0)) * timesOf(R); R.score += pts; R.caught++; R.streak++; R.top = Math.max(R.top, R.streak); if (clean) R.clean++; R.ev.push({ k: i.k, x, pts, clean });
      if (++R.inPage >= ROUND.perPage) { R.inPage = 0; R.page++; R.score += ROUND.pageBonus; const back = R.page % 3 === 0 && R.lives < ROUND.lives; if (back) R.lives++; R.ev.push({ k: "page", back }); }
    } else if (u > 1.05) { i.done = true; if (i.k === "ball") { R.lives--; R.streak = 0; R.ev.push({ k: "miss", x }); } } }
  R.items = R.items.filter(i => !i.hit && R.t - i.t0 < i.T * 1.3); if (R.lives <= 0 || R.t >= ROUND.longest) R.over = true;
  return R;
}
/* Moves are kept as "ticks since the last change . place in thousandths", in base 36, then "|" and the length of the round. */
const newMoves = () => ({ s: [], at: 0, x: 500 });
function noteMove(M, t, want) { const x = Math.round(Math.max(0, Math.min(1, want)) * 1000); if (t % 2 === 0 && x !== M.x) { M.s.push((t - M.at).toString(36) + "." + x.toString(36)); M.at = t; M.x = x; } return M.x / 1000; }
const packMoves = (M, t) => M.s.join(",") + "|" + t.toString(36);
function replay(seed, text, g) { // null when the moves make no sense
  const m = /^([0-9a-z.,]*)\|([0-9a-z]{1,4})$/.exec(String(text)); if (!m) return null; const end = parseInt(m[2], 36); if (end > ROUND.longest) return null;
  const list = m[1] ? m[1].split(",").map(p => p.split(".").map(n => parseInt(n, 36))) : []; let at = 0; for (const p of list) { if (p.length !== 2 || !(p[0] >= 0) || !(p[1] >= 0 && p[1] <= 1000)) return null; p[0] = at += p[0]; }
  const R = newRound(seed, g); let i = 0, x = .5; while (R.t < end && !R.over) { while (i < list.length && list[i][0] <= R.t) x = list[i++][1] / 1000; stepRound(R, x); } return R;
}
const roundSum = R => ({ score: R.score, page: R.page, caught: R.caught, top: R.top, clean: R.clean, ticks: R.t, ot: R.ot || 0 });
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
