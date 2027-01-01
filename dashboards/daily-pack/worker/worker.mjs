// Built from src/ by build.py. Don't edit by hand.
/* ============================================================
   DAILY PACK SETTINGS: change anything here, nothing else needs editing.
   After changing RATES, EXCHANGE or CARDS_PER_PACK, re-run test/simulate.mjs
   to see how long the binder takes to fill.
   ============================================================ */
const CONFIG = {
  GAME_NAME: "Playbook",     // the collecting side. The hoop game's own name is GAME, below.
  CARDS_PER_PACK: 5,
  // Pull rates per card, in percent. They must add up to 100.
  RATES: { base: 54, uncommon: 27, rare: 13, legendary: 5, story: 1 },
  // Only these come in a foil version, and FOIL is how many of them in a hundred do. Rares, legendaries and Storybook cards have one version each, with a shine of their own.
  FOIL_IN: ["base", "uncommon"],
  FOIL: 5,
  // Spares of one rarity needed for a one-card pack of the same rarity. The card is random, so it may be another spare.
  EXCHANGE: { base: 10, uncommon: 6, rare: 4, legendary: 2 },
  // The chance, in percent, that a swap gives a card one rarity up. For legendaries that's a Storybook card you don't have.
  SWAP_UP: 10,
  SUBSCRIBER_EXTRA_PACK: true, // for paid subscribers
  TIME_ZONE: "America/Chicago", // a new day starts at midnight here
  FIRST_SEASON: "2027-Q1",    // days before this quarter count toward it (a preseason)
  // Rewards for coming back, all in the game only. foil counts every day the daily pack is opened. The track counts days in a row: packs says which day brings which one-card pack, and after the last day it starts again.
  STREAK: { foil: 7, days: 14, packs: { 4: "uncommonPack", 9: "rarePack", 14: "legendPack" } },
  // The game and the weekly leaderboard. How it plays is in src/round.js.
  GAME: "Shot Clock",
  // Each player's best score of each day goes on the board, so seven a week at most. Nothing is added up. Packs go by a player's highest place, once.
  // For each place down to "to": bonus packs of five cards, then one-card packs, Storybook, legendary or rare.
  BOARD: { show: 25, packs: [{ to: 1, packs: 3, tales: 1 }, { to: 3, packs: 2, legends: 1 }, { to: 10, packs: 1, rares: 1 }, { to: 25, packs: 1 }] },
  // High scores from before this day don't count. Shot Clock went from 15-second quarters to 10 the night before.
  SCORES_FROM: "2027-01-01",
  // Accounts (live site only). Where "Log in" sends people: the Tome page whose Play button carries their subscription.
  ACCOUNTS: false,            // build.py turns this on for the live site
  LOGIN_URL: "https://read.tomecollective.com/p/daily-pack",
  HOME_URL: "https://www.tomecollective.com", // where the Home button goes
  JOIN_URL: "https://read.tomecollective.com/subscribe",
  SHOW_TEST_TOOLS: true,      // set to false (or delete the marked block) before this goes public
};
const RARITIES = ["base", "uncommon", "rare", "legendary"];
const RARITY = {
  base:      { label: "Base",       color: "#F4E3B5", pips: 1 },
  uncommon:  { label: "Uncommon",   color: "#4FD6A0", pips: 2 },
  rare:      { label: "Rare",       color: "#9C8BFF", pips: 3 },
  legendary: { label: "Legendary", color: "#FFB515", pips: 4 },
  story:     { label: "Storybook", color: "#FF6F91", pips: 1 }, // the special cards below: outside the 120, one design each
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
  { id:"clt", city:"Charlotte",     what:"hornet",            a:"#FFC933", b:"#E8F7FF", c:"#4A3427", d:"#FF9A2E", bg:"#FFB9C9", bg2:"#B8E8A0", hr:-65 },
  { id:"mia", city:"Miami",         what:"flame",             a:"#FF6B3D", b:"#FFD84D", c:"#FFA02E", d:"#FFF3B8", bg:"#8FE3E0", bg2:"#D6C2FF", hr:160, allC:true },
  { id:"orl", city:"Orlando",       what:"top hat and wand",         a:"#5A3F7E", b:"#FFFFFF", c:"#FF6F9C", d:"#FFD94A", bg:"#A5E8C8", bg2:"#FFD9A0", hr:70 },
  { id:"dcx", city:"Washington",    what:"wizard hat",        a:"#5B63C9", b:"#A9B0F5", c:"#FFD94A", d:"#FF9CC2", bg:"#FFC98F", bg2:"#BFEFD8", hr:80 },
  // Mountains and north
  { id:"den", city:"Denver",        what:"gold nugget",       a:"#FFC02E", b:"#FFE98F", c:"#E8960F", d:"#9A5B34", bg:"#C9B0F2", bg2:"#9DE5C8", hr:250, allC:true },
  { id:"msp", city:"Minnesota",     what:"wolf on a log",     a:"#8E99A8", b:"#FFFFFF", c:"#A8683C", d:"#5D6675", bg:"#FFCF7A", bg2:"#FFB9CF", hr:60, keepB:true },
  { id:"okc", city:"Oklahoma City", what:"storm cloud",       a:"#8C86A8", b:"#C9C4DE", c:"#FFE04A", d:"#7CC7E8", bg:"#A8EBC8", bg2:"#FFC2B0", hr:-70 },
  { id:"pdx", city:"Portland",      what:"trail sign", a:"#B9793F", b:"#E9B878", c:"#FFD94A", d:"#4E8F5B", bg:"#A9D9F5", bg2:"#FFD0B0", hr:170 },
  { id:"slc", city:"Utah",          what:"saxophone",         a:"#FFB93B", b:"#FFE59A", c:"#FFFFFF", d:"#C67A14", bg:"#FF9F90", bg2:"#BFE3FF", hr:150 },
  // West coast
  { id:"sfo", city: "Bay Area",      what:"warrior helmet",    a:"#C9A063", b:"#F2DCA6", c:"#EF5B5B", d:"#8B6A3A", bg:"#F5B5D8", bg2:"#A9E6DC", hr:170 },
  { id:"lax", city:"Los Angeles",   what:"clipper ship",      a:"#A5623A", b:"#FFF8E4", c:"#3FA6C9", d:"#7A4A24", bg:"#FFDF7E", bg2:"#FFB9A8", hr:180, keepB:true },
  { id:"hwd", city:"Los Angeles",   what:"lake with a canoe", a:"#38AFC4", b:"#A6E9EE", c:"#E9573F", d:"#3F9A63", bg:"#FFC3A0", bg2:"#D3EE9A", hr:140 },
  { id:"phx", city:"Phoenix",       what:"sun and cactus",    a:"#FFC933", b:"#FFE98F", c:"#FF9A2E", d:"#3F9F74", bg:"#8FD8F0", bg2:"#FFC0B8", hr:-70 },
  { id:"sac", city:"Sacramento",    what:"crown",             a:"#FFC93C", b:"#FFE98F", c:"#E8505B", d:"#35A98F", bg:"#9DDDE8", bg2:"#FFC4B8", hr:110 },
  // Southwest
  { id:"dal", city:"Dallas",        what:"wild horse",        a:"#C98A52", b:"#F4D2A5", c:"#5B3A26", d:"#3E291D", bg:"#A9E6DC", bg2:"#FFD27F", hr:-120 },
  { id:"hou", city:"Houston",       what:"rocket",            a:"#F7F7F2", b:"#CFE3EA", c:"#F2803A", d:"#3CB9C9", bg:"#B7A5F2", bg2:"#C5EF95", hr:150, allC:true },
  { id:"mem", city:"Memphis",       what:"grizzly bear",      a:"#8F5A34", b:"#E3B98A", c:"#FFFFFF", d:"#5A3620", bg:"#C8EC8A", bg2:"#FFC98F", hr:255 },
  { id:"nol", city:"New Orleans",   what:"pelican",           a:"#FFFFFF", b:"#D5DEE6", c:"#FF9A2E", d:"#5F6B7A", bg:"#FFB9DD", bg2:"#A9E6DC", hr:150, allC:true, keepB:true },
  { id:"sat", city:"San Antonio",   what:"cowboy boot and spur",     a:"#B26A3C", b:"#E8B27A", c:"#C9D6DB", d:"#6E3F22", bg:"#9BE3D3", bg2:"#FFD98A", hr:160 },
];
CAST.sort((x, y) => x.city < y.city ? -1 : x.city > y.city ? 1 : 0); // the binder and the card numbers run from A to Z
/* Five special cards a season: full-art matchups that mark a real game. Facts only: two cities and a date, never who won.
   Each one has its own drawing in src/art.js under the same id. A new season needs five new lines here and five new drawings.
   sb is the card's own SB number. It never starts over: the secret card is SB-6, so the next season runs from SB-7 to SB-12.
   A card marks a game that was played before its season starts. Dates checked January 1, 2027, at nba.com and espn.com. */
const STORIES = [
  { id:"s1a", sb:1, season:"2027-Q1", title:"Opening Night",   cities:["Philadelphia", "New York"],     date:"October 20, 2026" },
  { id:"s1b", sb:2, season:"2027-Q1", title:"Mexico City",     cities:["Denver", "Indiana"],            date:"November 7, 2026" },
  { id:"s1c", sb:3, season:"2027-Q1", title:"Cup Final",       cities:["San Antonio", "Boston"],        date:"December 11, 2026" },
  { id:"s1d", sb:4, season:"2027-Q1", title:"Christmas Day",   cities:["San Antonio", "New York"],      date:"December 25, 2026" },
  { id:"s1g", sb:5, season:"2027-Q1", title:"Father and Son",  cities:["Philadelphia", "Los Angeles"],  date:"December 25, 2026" },
  /* Q2 2027, the first of five. The other four, SB-8 to SB-11, and a new secret card, SB-12, come before April 1. */
  { id:"s1e", sb:7, season:"2027-Q2", title:"Paris",           cities:["San Antonio", "New Orleans"],  date:"January 14, 2027" },
];
/* A card that changed seasons after the season began: a copy pulled before the change becomes the card that took its pocket. */
const MOVED = { "2027-Q1": { "s1e-story": "s1g-story" } };
/* The secret sixth Storybook card, earned by filling the binder: a stained glass window of five cities, a different five each season, drawn in src/glass.js.
   A full binder keeps the card of its own season. The other 25 cities follow, five a quarter, through Q2 2028. */
const SECRETS = [
  { id:"x1", sb:6, season:"2027-Q1", title:"The Atlantic Window", cities:["Boston", "Brooklyn", "New York", "Philadelphia", "Toronto"] },
];
/* ---------- Game rules. No drawing here, so the tests can run this file by itself. ---------- */
const CARD_IDS = CAST.flatMap(c => RARITIES.map(r => c.id + "-" + r));
const castById = Object.fromEntries(CAST.map(c => [c.id, c]));
const storyById = Object.fromEntries(STORIES.map(s => [s.id, s]));
const secretById = Object.fromEntries(SECRETS.map(s => [s.id, s]));
const secretOf = season => (SECRETS.filter(s => s.season <= season).at(-1) || SECRETS[0]).id + "-secret"; // the card a full binder of that season earns
const storiesOf = season => STORIES.filter(s => s.season === season).map(s => s.id + "-story");
const rarityOf = id => id.split("-")[1];
const cardNo = id => { const [c, r] = id.split("-"); if (r === "story") return CARD_IDS.length + 1 + storiesOf(storyById[c].season).indexOf(id); return RARITIES.indexOf(r) * CAST.length + CAST.findIndex(x => x.id === c) + 1; };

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
const seasonInfo = q => ({ key: q, no: qIndex(q) - qIndex(CONFIG.FIRST_SEASON) + 1, name: q.slice(5) + " " + q.slice(0, 4), mood: +q.slice(6) - 1 });
const seasonEnd = q => { const n = +q.slice(6), y = +q.slice(0, 4); const next = n === 4 ? (y + 1) + "-01-01" : y + "-" + String(n * 3 + 1).padStart(2, "0") + "-01"; return addDays(next, -1); };

const freshBinder = season => ({ season, cards: {}, secret: false });
const freshDay = d => ({ d, opened: { daily: false, subscriber: false, hoop: false }, round: { n: 0, best: 0 } }); // round: how many played today, and the best score
const weekOf = day => addDays(day, -((new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7)); // the Monday
const freshWeek = k => ({ k, days: {} }); // the best score of each day
const freshState = day => ({ v: 1, offset: 0, subscriber: false, sound: false, cur: freshBinder(quarterOf(day)), shelf: [],
  streak: { n: 0, last: "", best: 0 }, days: 0, uncommonPack: 0, rarePack: 0, goldBack: false, today: freshDay(day), week: freshWeek(weekOf(day)), due: null, held: 0, tale: 0, gave: null, last: null, stats: { packs: 0, best: 0 } });
function moveCards(S) { // true if a binder held a card that has moved to another season
  let hit = false;
  for (const B of [S.cur, ...S.shelf]) for (const [from, to] of Object.entries(MOVED[B.season] || {})) if (B.cards[from]) { const h = B.cards[to] || (B.cards[to] = { n: 0 }); h.n += B.cards[from].n; delete B.cards[from]; hit = true; }
  return hit;
}
function mend(S) { // saves from the earlier previews
  if (!S.today.round) { const r = S.today.rounds?.hoop, o = S.today.opened; S.today = { ...freshDay(S.today.d), opened: { daily: !!o.daily, subscriber: !!o.subscriber, hoop: !!o.hoop }, round: { n: r?.done ? 1 : 0, best: r?.score || 0 } }; }
  if (!S.week?.days) S.week = { k: weekOf(S.today.d), days: S.week?.hoop || {} }; if (!S.due?.days) S.due = null; S.held = S.held || 0; S.tale = S.tale || 0; S.rarePack = S.rarePack || 0; S.uncommonPack = S.uncommonPack || 0; S.days = S.days || S.streak.best; S.last = S.last?.score ? S.last : null; if (typeof S.stats.best !== "number") S.stats = { packs: S.stats.packs, best: S.stats.best?.hoop || 0 };
  for (const B of [S.cur, ...S.shelf]) for (const id in B.cards) if (!canFoil(id)) delete B.cards[id].f; // rares and legendaries used to have foils
  moveCards(S);
  return S;
}

/* Moves the save to `day`: new packs each day, a new binder each season. */
function rollTo(S, day) {
  let changed = false, newSeason = false;
  if (S.today.d !== day) { S.today = freshDay(day); changed = true; }
  const k = weekOf(day); if (k !== S.week.k) { if (weekBest(S.week)) S.due = S.week; S.week = freshWeek(k); changed = true; } // due: a finished week whose place isn't settled yet
  const q = quarterOf(day);
  if (q !== S.cur.season) {
    if (Object.keys(S.cur.cards).length || S.cur.secret) { S.shelf.unshift(S.cur); newSeason = true; }
    S.cur = freshBinder(q); changed = true;
  }
  return { changed, newSeason };
}
const liveStreak = S => S.streak.last && daysBetween(S.streak.last, S.today.d) <= 1 ? S.streak.n : 0;
/* How many boxes of the track are checked. It starts again the day after the last box, and a missed day empties it. */
const trackDay = S => { const n = liveStreak(S), L = CONFIG.STREAK.days; return n && S.streak.last === S.today.d ? (n - 1) % L + 1 : n % L; };
const packReady = (S, k) => !S.today.opened[k] && (k === "daily" || (k === "subscriber" && CONFIG.SUBSCRIBER_EXTRA_PACK && S.subscriber) || (k === "hoop" && S.today.round.n > 0)) || (k === "held" && S.held > 0) || (k === "tale" && S.tale > 0) || (k === "uncommonPack" && S.uncommonPack > 0) || (k === "rarePack" && S.rarePack > 0) || (k === "legendPack" && S.legendPack > 0);
const PACKS = ["daily", "subscriber", "hoop", "held", "uncommonPack", "rarePack", "legendPack", "tale"], packsReady = S => PACKS.filter(k => packReady(S, k));

function rollRarity(rnd) { let x = rnd() * 100; for (const r in CONFIG.RATES) { x -= CONFIG.RATES[r]; if (x < 0) return r; } return "base"; }
const rollCard = (rnd, season) => { let r = rollRarity(rnd); if (r === "story") { const s = storiesOf(season); if (s.length) return s[Math.floor(rnd() * s.length)]; r = "legendary"; } return CAST[Math.floor(rnd() * CAST.length)].id + "-" + r; };
const canFoil = id => CONFIG.FOIL_IN.includes(rarityOf(id)), FOIL_IDS = CARD_IDS.filter(canFoil);
/* In a binder, n is every copy of a card and f is how many of those are foil. */
const give = (S, id) => { const c = S.cur.cards[id] || (S.cur.cards[id] = { n: 0 }); c.n++; return c.n === 1; };
/* A foil you don't have yet, from the base and uncommon cards. */
function freeFoil(S, rnd) { const left = FOIL_IDS.filter(id => !S.cur.cards[id]?.f); if (!left.length) return null; const id = left[Math.floor(rnd() * left.length)], c = { id, isNew: give(S, id) }; turnFoil(S, c); return id; }
/* A Storybook pack holds one Storybook card, one you don't have yet until you have all five. */
const rollTale = (S, rnd) => { const all = storiesOf(S.cur.season), left = all.filter(id => !S.cur.cards[id]), from = left.length ? left : all.length ? all : idsOf("legendary"); return from[Math.floor(rnd() * from.length)]; };
const plainOf = c => c ? c.n - (c.f || 0) : 0;
function turnFoil(S, c) { const h = S.cur.cards[c.id]; c.foil = true; h.f = (h.f || 0) + 1; c.newFoil = h.f === 1; }
const foilRoll = (S, cards, rnd) => { for (const c of cards) if (canFoil(c.id) && rnd() * 100 >= 100 - CONFIG.FOIL) turnFoil(S, c); };

/* True once per season, on the pack that completes the binder. */
const justFilled = S => { if (S.cur.toldFull || ownedCount(S.cur) < CARD_IDS.length) return false; S.cur.toldFull = S.cur.secret = S.goldBack = true; return true; }; // the full binder brings the secret card and gold card backs
/* Opens a pack: cards go in the binder at once, so closing the page mid-reveal loses nothing. */
function openPack(S, kind, rnd = Math.random) {
  if (!packReady(S, kind)) return null;
  const one = { tale: "story", uncommonPack: "uncommon", rarePack: "rare", legendPack: "legendary" }[kind];
  if (one) { S[kind]--; S.stats.packs++; const left = missingOf(S.cur, one), pool = left.length ? left : idsOf(one), id = kind === "tale" ? rollTale(S, rnd) : pool[Math.floor(rnd() * pool.length)]; // an uncommon, rare or legendary you don't have yet, until you have them all
    return { kind, single: true, rewards: [], cards: [{ id, isNew: give(S, id), foil: false }], full: justFilled(S) }; }
  if (kind === "held") S.held--; else S.today.opened[kind] = true; S.stats.packs++;
  const cards = Array.from({ length: CONFIG.CARDS_PER_PACK }, () => { const id = rollCard(rnd, S.cur.season); return { id, isNew: give(S, id), foil: false }; }); foilRoll(S, cards, rnd);
  const rewards = [];
  if (kind === "daily") {
    const K = CONFIG.STREAK, day = S.today.d;
    S.streak.n = S.streak.last && daysBetween(S.streak.last, day) === 1 ? S.streak.n + 1 : 1;
    S.streak.last = day; S.streak.best = Math.max(S.streak.best, S.streak.n);
    const n = S.streak.n, d = ++S.days;
    if (d % K.foil === 0) { const id = freeFoil(S, rnd); if (!id) S.held++; rewards.push(id ? { type: "foil", id, n: d } : { type: "pack", n: d, all: true }); } // every foil found: a bonus pack instead
    const k = K.packs[trackDay(S)]; if (k) { S[k] = (S[k] || 0) + 1; rewards.push({ type: k, n }); }
  }
  return { kind, cards, rewards, full: justFilled(S) };
}
/* Any number of rounds a day. The first one brings the pack, whatever the score, and the best one goes on the board. */
function endRound(S, score) { const r = S.today.round, d = S.today.d; r.n++; const up = score > r.best; if (up) r.best = S.week.days[d] = score; S.stats.best = Math.max(S.stats.best, score); return up; }
const weekBest = w => Math.max(0, ...Object.values(w.days));
const boardPacks = place => { const p = place && CONFIG.BOARD.packs.find(p => place <= p.to) || {}; return { packs: p.packs || 0, tale: p.tales || 0, legend: p.legends || 0, rare: p.rares || 0 }; };
function settleWeek(S, at) { // at: { place, of, score } for the player's highest place, or null
  const g = boardPacks(at ? at.place : 0); S.last = { k: S.due.k, place: at ? at.place : 0, of: at ? at.of : 0, score: at ? at.score : 0, ...g, seen: false }; S.due = null;
  S.held += g.packs; S.tale += g.tale; S.rarePack = (S.rarePack || 0) + g.rare; S.legendPack = (S.legendPack || 0) + g.legend; // binders saved before legendary packs have no count for them
}
/* Packs Tome sent as a gift. */
function giveGift(S, packs, tales) { S.held += packs; S.tale += tales; const g = S.gave && !S.gave.seen ? S.gave : { packs: 0, tales: 0 }; S.gave = { packs: g.packs + packs, tales: g.tales + tales, seen: false }; }
const GIFT = { packs: 10, tales: 3 }; // the most in one gift
/* A leaderboard name someone types. The page uses this for quick feedback, and the server checks again and adds the word filter. */
const NAME = { min: 3, max: 20 };
function tidyName(raw) {
  const name = String(raw ?? "").normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim(), n = [...name].length;
  if (n > NAME.max) return { error: "long" }; if (/[^\p{Script=Latin}0-9 '_-]/u.test(name)) return { error: "chars" }; // no dots, slashes or @, so no links or email addresses
  if (n < NAME.min || (name.match(/\p{L}/gu) || []).length < 2) return { error: "short" };
  return (name.match(/\d/g) || []).length > 4 ? { error: "digits" } : { name };
}
const idsOf = r => CAST.map(c => c.id + "-" + r);
const sparesOf = (B, r) => idsOf(r).reduce((s, id) => s + Math.max(0, plainOf(B.cards[id]) - 1), 0);
const missingOf = (B, r) => idsOf(r).filter(id => !B.cards[id]);
const ownedCount = B => CARD_IDS.filter(id => B.cards[id]).length, foilCount = B => FOIL_IDS.filter(id => B.cards[id]?.f).length;
function spend(B, r, k) { // takes from the tallest pile first, never the last regular copy and never a foil
  while (k--) { const id = idsOf(r).reduce((m, x) => plainOf(B.cards[x]) > plainOf(B.cards[m]) ? x : m); B.cards[id].n--; }
}
const storyLeft = B => storiesOf(B.season).filter(id => !B.cards[id]);
const UP = { base: "uncommon", uncommon: "rare", rare: "legendary" };
const canUp = (B, r) => r === "legendary" ? storyLeft(B).length > 0 : missingOf(B, UP[r]).length > 0; // is there something one rarity up still to find?
const canExchange = (S, r) => sparesOf(S.cur, r) >= CONFIG.EXCHANGE[r] && (missingOf(S.cur, r).length > 0 || canUp(S.cur, r));
function exchange(S, r, rnd = Math.random) { // spares become a one-card pack: a random city in the same rarity, or now and then one up
  if (!canExchange(S, r)) return null;
  const B = S.cur, lucky = canUp(B, r) && rnd() * 100 < CONFIG.SWAP_UP;
  spend(B, r, CONFIG.EXCHANGE[r]); S.stats.packs++;
  const id = lucky && r === "legendary" ? rollTale(S, rnd) : CAST[Math.floor(rnd() * CAST.length)].id + "-" + (lucky ? UP[r] : r), cards = [{ id, isNew: give(S, id), foil: false }]; foilRoll(S, cards, rnd);
  return { kind: r, swap: true, up: lucky, single: true, rewards: [], cards, full: justFilled(S) };
}
/* ---------- The game: catch basketballs in the hoop, against the clock. Pure rules: the same seed and the same moves always give the same score,
   so the server can replay a round and check it. No sin or cos here: they can differ between browsers. ---------- */
const HOOP = { tps: 60, line: .86, speed: 2.6, half: .125, clean: .098, rim: .165, hops: 2, // half: how wide the rim is drawn. Inside "clean" the ball drops in; out to "rim" it bounces, up to "hops" times.
  quarter: 10, quarters: 4, rush: 5, every: 50, more: 10, faster: .88, // every 50 points earns 10 more seconds, and each overtime takes 12 percent off the times below
   basket: 2, gold: 3, run: 10, runPays: 5, // every 10 balls caught in a row pays 5 more points
  cost: { whistle: 1, brick: 2, ice: 0 }, freeze: 60 };
/* The pace of each stretch: ticks to fall, ticks between drops, then the share of whistles, bricks and ice. The fifth one is the last five seconds, and overtimes speed up from there.
   Everything but gold falls straight down until overtime. From then on things slant and wiggle, more so in each one. */
const PACE = [[142, 52, .14, 0, 0], [120, 45, .13, .08, 0], [101, 38, .12, .11, .06], [86, 32, .13, .14, .08], [68, 27, .14, .16, .09]];
const LAST = HOOP.quarter * HOOP.quarters * HOOP.tps; // when the fourth quarter ends
const LONGEST = HOOP.tps * 240;
const overtimeNo = R => R.t < LAST ? 0 : 1 + Math.floor((R.t - LAST) / (HOOP.more * HOOP.tps));
const quarterOf4 = R => R.t >= LAST ? 5 : 1 + Math.floor(R.t / (HOOP.quarter * HOOP.tps)); // 5 = overtime
const paceNo = R => R.t >= LAST - HOOP.rush * HOOP.tps ? 4 : quarterOf4(R) - 1;
const seedNo = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function dice(R) { R.r = R.r + 0x6D2B79F5 | 0; let t = Math.imul(R.r ^ R.r >>> 15, 1 | R.r); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const newRound = seed => ({ r: seedNo(seed) | 0, t: 0, end: LAST, x: .5, cold: 0, items: [], next: 40, mark: HOOP.every, score: 0, ot: 0, streak: 0, top: 0, runs: 0, caught: 0, boards: 0, over: false, ev: [] });
const swing = v => { v %= 2; return v < 1 ? 4 * v * (1 - v) : -4 * (v - 1) * (2 - v); };
const placeOf = (i, t) => { const u = (t - i.t0) / i.T, k = Math.min(u, 1), x = i.sx + (i.lx - i.sx) * k; // u reaches 1 at the rim
  return i.hop ? { u, x, y: HOOP.line - i.h * 4 * u * (1 - u) } : { u, x: x + (i.w ? i.w * swing(k * i.n) : 0), y: -.06 + (HOOP.line + .06) * (u * .6 + u * u * .4) }; };
const good = i => i.k === "ball" || i.k === "gold";
function drop(R) {
  let [fall, gap, w, b, c] = PACE[paceNo(R)]; const ot = overtimeNo(R); for (let n = Math.min(9, ot); n > 0; n--) { fall *= HOOP.faster; gap *= HOOP.faster; }
  const q = dice(R), k = q < .1 ? "gold" : q < .1 + w ? "whistle" : q < .1 + w + b ? "brick" : q < .1 + w + b + c ? "ice" : "ball", x = .1 + dice(R) * .8;
  const i = { k, t0: R.t, T: fall * (.9 + dice(R) * .2), lx: x, sx: x, w: 0, n: 2, a: dice(R) * 6 - 3, hop: 0 };
  if (k === "gold") { i.sx = x < .5 ? Math.min(.96, x + .42 + dice(R) * .4) : Math.max(.04, x - .42 - dice(R) * .4); i.T *= .86; } // cuts across the court
  else { if (k === "brick") i.T *= .8;
    if (ot) { const wild = Math.min(.9, .35 + .15 * ot); if (dice(R) < wild) i.sx = Math.max(.06, Math.min(.94, x + (dice(R) - .5) * .7)); if (dice(R) < wild) { i.w = (.05 + dice(R) * .07) * (x < .2 || x > .8 ? .5 : 1); i.n = 2 + Math.floor(dice(R) * 2) * 2; } } }
  R.items.push(i); R.next = R.t + Math.round(gap * (.85 + dice(R) * .3));
}
function bounce(R, i, off) { // off the rim, up, and down again on the side it hit
  const side = off < 0 ? -1 : 1, far = .13 + dice(R) * .13; let to = i.lx + side * far; if (to < .07 || to > .93) to = i.lx - side * (far + .08);
  i.hop++; i.spin = (i.spin || 0) + i.a * (R.t - i.t0) / 60; i.sx = i.lx; i.lx = to; i.t0 = R.t; i.T = 44 + dice(R) * 12; i.h = .26 + dice(R) * .14; R.ev.push({ k: "rim", x: i.sx });
}
function stepRound(R, want) { // one sixtieth of a second
  if (R.over) return R; const q0 = quarterOf4(R) + overtimeNo(R), m = HOOP.speed / HOOP.tps; R.t++; R.ev = [];
  if (R.cold > 0) R.cold--; else R.x += Math.max(-m, Math.min(m, want - R.x)); if (R.t >= R.next && R.t < R.end) drop(R);
  for (const i of R.items) { if (i.done || placeOf(i, R.t).u < 1) continue; const off = i.lx - R.x, d = Math.abs(off);
    if (!good(i)) { i.done = true; if (d >= HOOP.clean) continue; i.hit = true; const c = Math.min(R.score, HOOP.cost[i.k]), was = R.streak; R.score -= c; R.streak = 0; if (i.k === "ice") R.cold = HOOP.freeze; R.ev.push({ k: i.k, x: i.lx, pts: -c, bad: true, was }); continue; }
    if (d >= HOOP.clean && d < HOOP.rim && i.hop < HOOP.hops) { bounce(R, i, off); continue; }
    i.done = true; if (d >= HOOP.clean) { R.ev.push({ k: "miss", x: i.lx, was: R.streak }); R.streak = 0; continue; }
    const pts = i.k === "gold" ? HOOP.gold : HOOP.basket; i.hit = true; R.score += pts; R.caught++; if (i.hop) R.boards++; R.streak++; R.top = Math.max(R.top, R.streak); R.ev.push({ k: i.k, x: i.lx, pts, back: i.hop > 0 });
    if (R.streak % HOOP.run === 0) { R.score += HOOP.runPays; R.runs++; R.ev.push({ k: "run", n: R.streak, pts: HOOP.runPays }); }
    if (R.score >= R.mark) { R.mark += HOOP.every; R.ot++; R.end += HOOP.more * HOOP.tps; R.ev.push({ k: "time" }); } }
  R.items = R.items.filter(i => !i.hit && R.t - i.t0 < i.T * 1.3);
  if (R.t >= R.end || R.t >= LONGEST) R.over = true; else if (quarterOf4(R) + overtimeNo(R) !== q0) R.ev.push({ k: "quarter", n: quarterOf4(R) + Math.max(0, overtimeNo(R) - 1) }); else if (R.t === LAST - HOOP.rush * HOOP.tps) R.ev.push({ k: "rush" });
  return R;
}
/* Moves are kept as "ticks since the last change . place in thousandths", in base 36, then "|" and the length of the round. */
const newMoves = () => ({ s: [], at: 0, x: 500 });
function noteMove(M, t, want) { const x = Math.round(Math.max(0, Math.min(1, want)) * 1000); if (t % 2 === 0 && x !== M.x) { M.s.push((t - M.at).toString(36) + "." + x.toString(36)); M.at = t; M.x = x; } return M.x / 1000; }
const packMoves = (M, t) => M.s.join(",") + "|" + t.toString(36);
function replay(seed, text) { // null when the moves make no sense
  const m = /^([0-9a-z.,]*)\|([0-9a-z]{1,4})$/.exec(String(text)); if (!m) return null; const end = parseInt(m[2], 36); if (end > LONGEST) return null;
  const list = m[1] ? m[1].split(",").map(p => p.split(".").map(n => parseInt(n, 36))) : []; let at = 0; for (const p of list) { if (p.length !== 2 || !(p[0] >= 0) || !(p[1] >= 0 && p[1] <= 1000)) return null; p[0] = at += p[0]; }
  const R = newRound(seed); let i = 0, x = .5; while (R.t < end && !R.over) { while (i < list.length && list[i][0] <= R.t) x = list[i++][1] / 1000; stepRound(R, x); } return R;
}
const roundSum = R => ({ score: R.score, caught: R.caught, top: R.top, runs: R.runs, boards: R.boards, ticks: R.t, ot: R.ot });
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
