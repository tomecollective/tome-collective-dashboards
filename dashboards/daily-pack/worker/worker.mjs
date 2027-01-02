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
  // Survival, the daily challenge. Everyone gets the same run that day. tries: how many count. clear: clear this many stages for a foil pack, once a day.
  // top: this many places on the day's board get one more after midnight, and so do the day's best Shot Clock scores from clockFrom on. most: how many of those one player can get for one day.
  // The stages themselves are SURVIVAL in src/round.js. from: the day it opens on the live site. Until then there is one Shot Clock, with no modes to pick. The private preview always shows both.
  DAILY: { from: "2027-01-04", tries: 3, clear: 1, top: 3, clockFrom: "2027-01-04", most: 1 },
  // High scores from before this day don't count. Shot Clock went from 15-second quarters to 10 the night before.
  SCORES_FROM: "2027-01-01",
  // Sharing a score or a card (live site only). The link's page is /s/<code> and its preview is a picture drawn in src/share.js. Nothing is given for sharing or posting.
  // friend: bonus packs for both players when someone new opens a first pack from a reader's link. Each reader gets it once a week at most.
  SHARE: { friend: 1 },
  // Accounts (live site only). Where "Log in" sends people: the Tome page whose Play button carries their subscription.
  ACCOUNTS: false,            // build.py turns this on for the live site
  LOGIN_URL: "https://read.tomecollective.com/p/daily-pack",
  HOME_URL: "https://www.tomecollective.com", // where the Home button goes
  JOIN_URL: "https://read.tomecollective.com/subscribe",
  SHOW_TEST_TOOLS: true,      // set to false (or delete the marked block) before this goes public
};
const MODES = { clock: "Top score mode", survival: "Survival mode" }; // the two ways to play Shot Clock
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
  if (S.today.d !== day) { const was = S.today, D = S.daily && S.daily.d === was.d ? S.daily : null, best = was.d >= CONFIG.DAILY.clockFrom ? was.round.best : 0; // a finished day whose places aren't settled yet
    if (D || best) S.dayDue = { ...(D || freshDaily(was.d)), round: best }; S.daily = null; S.today = freshDay(day); changed = true; }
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
const packReady = (S, k) => !S.today.opened[k] && (k === "daily" || (k === "subscriber" && CONFIG.SUBSCRIBER_EXTRA_PACK && S.subscriber) || (k === "hoop" && S.today.round.n > 0)) || (k === "held" && S.held > 0) || (k === "foilPack" && S.foilPack > 0) || (k === "tale" && S.tale > 0) || (k === "uncommonPack" && S.uncommonPack > 0) || (k === "rarePack" && S.rarePack > 0) || (k === "legendPack" && S.legendPack > 0);
const PACKS = ["daily", "subscriber", "hoop", "foilPack", "held", "uncommonPack", "rarePack", "legendPack", "tale"], packsReady = S => PACKS.filter(k => packReady(S, k));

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
  if (kind === "foilPack") { S.foilPack--; S.stats.packs++; const had = new Set(Object.keys(S.cur.cards)), id = freeFoil(S, rnd); // one foil you don't have yet. Once they're all found, an uncommon card instead
    if (id) return { kind, single: true, rewards: [], cards: [{ id, isNew: !had.has(id), foil: true, newFoil: true }], full: justFilled(S) };
    const left = missingOf(S.cur, "uncommon"), pool = left.length ? left : idsOf("uncommon"), u = pool[Math.floor(rnd() * pool.length)]; return { kind, single: true, rewards: [], cards: [{ id: u, isNew: give(S, u), foil: false }], full: justFilled(S) }; }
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
/* Survival is the daily challenge. Everyone gets the same run that day and a few tries at it. A try is used when its first stage starts. The board counts how far someone got, and every cleared stage is banked at once,
   so a run can stop between two stages and go on later that day, on any device. Clearing enough stages brings a foil pack once that day, and after midnight the day's top places get one more.
   n: tries used. s: how far each one got, [stage, balls caught]. run: the try being played, and at: when its current stage began, or 0 between stages. */
const freshDaily = d => ({ d, v: SURVIVAL.v, n: 0, s: [], best: null, clear: false });
const dailyOf = S => S.daily && S.daily.d === S.today.d ? S.daily : freshDaily(S.today.d);
const triesLeft = S => Math.max(0, CONFIG.DAILY.tries - dailyOf(S).n);
const survivalOpen = day => day >= CONFIG.DAILY.from;
const further = (a, b) => !b || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]); // the stage first, then the balls caught
/* When the rules of the run change in the middle of a day, that day starts over: a run under way can't go on, and everyone gets their tries back. A foil pack already earned stays earned. */
function newRules(S) { let w = false; if (S.run && S.run.v !== SURVIVAL.v) { S.run = null; w = true; } if (S.daily && S.daily.v !== SURVIVAL.v) { S.daily = { ...freshDaily(S.daily.d), clear: S.daily.clear }; w = true; } return w; }
const runNow = S => S.run && S.run.d === S.today.d ? S.run : null;
function startRun(S, id, now) { const D = dailyOf(S); if (D.n >= CONFIG.DAILY.tries) return false; D.n++; D.s[D.n - 1] = null; S.daily = D; S.run = { id, v: SURVIVAL.v, d: D.d, n: D.n, ...carryOf({}), at: now }; return true; }
function endStage(S, R) { // R: the stage as it was played. Cleared, the run waits for the next one. Anything else ends it. One that ends just after midnight still counts for the day it began
  const run = S.run, D = S.daily && S.daily.d === run.d ? S.daily : S.dayDue && S.dayDue.d === run.d ? S.dayDue : null; S.run = R.cleared && !R.done ? { id: run.id, v: run.v, d: run.d, n: run.n, ...carryOf(R), lev: R.lev + 1, at: 0 } : null; if (!D) return { up: false, foil: false };
  const at = [stageOf(R), R.score], up = further(at, D.best), foil = !D.clear && at[0] > CONFIG.DAILY.clear; D.s[run.n - 1] = at; if (up) D.best = at; if (foil) { D.clear = true; S.foilPack = (S.foilPack || 0) + 1; }
  if (further(at, S.stats.surv)) S.stats.surv = at; return { up, foil };
}
/* at: { place, of } on the finished day's Survival board, and clock the same for that day's Shot Clock scores, or null. Someone near the top of both gets CONFIG.DAILY.most foil packs, not two. */
function settleDay(S, at, clock) {
  const near = x => x && x.place <= CONFIG.DAILY.top ? x : null, a = near(at), b = near(clock), foil = Math.min(CONFIG.DAILY.most, (a ? 1 : 0) + (b ? 1 : 0)); S.dayLast = { d: S.dayDue.d, survival: a, clock: b, foil, seen: false }; S.dayDue = null; S.foilPack = (S.foilPack || 0) + foil;
}
const weekBest = w => Math.max(0, ...Object.values(w.days));
const boardPacks = place => { const p = place && CONFIG.BOARD.packs.find(p => place <= p.to) || {}; return { packs: p.packs || 0, tale: p.tales || 0, legend: p.legends || 0, rare: p.rares || 0 }; };
function settleWeek(S, at) { // at: { place, of, score } for the player's highest place, or null
  const g = boardPacks(at ? at.place : 0); S.last = { k: S.due.k, place: at ? at.place : 0, of: at ? at.of : 0, score: at ? at.score : 0, ...g, seen: false }; S.due = null;
  S.held += g.packs; S.tale += g.tale; S.rarePack = (S.rarePack || 0) + g.rare; S.legendPack = (S.legendPack || 0) + g.legend; // binders saved before legendary packs have no count for them
}
/* Packs Tome sent as a gift. */
function giveGift(S, packs, tales, friends = 0) { S.held += packs; S.tale += tales; const g = S.gave && !S.gave.seen ? S.gave : { packs: 0, tales: 0 }; S.gave = { packs: g.packs + packs, tales: g.tales + tales, seen: false }; if (friends || g.friends) S.gave.friends = (g.friends || 0) + friends; } // friends: how many of them came from someone opening a first pack on this reader's link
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
/* A binder in short, for sharing: which cards of each rarity are in (one 0 or 1 for each city, A to Z), and the smaller counts that stand outside the 120. */
const binderSum = B => ({ season: B.season, own: RARITIES.map(r => idsOf(r).map(id => B.cards[id] ? 1 : 0).join("")), foils: foilCount(B), tales: storiesOf(B.season).filter(id => B.cards[id]).length + (B.secret ? 1 : 0), taleAll: storiesOf(B.season).length + 1 });
const fullness = n => n ? Math.max(1, Math.floor(n / CARD_IDS.length * 100)) : 0; // 100 only when it really is full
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
  quarter: 10, quarters: 4, rush: 5, more: 10, faster: .88, // enough points earn 10 more seconds (need, below), and each overtime takes 12 percent off the times in PACE
  run: 10, runPays: 5, // every 10 balls caught in a row pays 5 more points
  cost: { whistle: 1, brick: 2, ice: 0 }, freeze: 60 };
/* What a catch pays. Each set starts on its day, and a round keeps the set of the day it began, so the page and the server always agree and old rounds still check out.
   basket, gold, and board: a ball caught off the rim, gold or not. late: what they pay from that overtime on. need: what the next overtime costs, once n of them are earned.
   swish: a ball that drops in within this much of the middle on its first touch brings "extra" more.
   In a set with these, swish and off-the-rim points go on the score but not toward the next overtime, or a strong round would never end. */
const SCORING = [
  { from: "", basket: 2, gold: 3, swish: .03, extra: 0, need: () => 50 }, // off the rim paid the same as a clean catch, and a swish was only for show
  { from: "2027-01-04", basket: 2, gold: 3, board: 1, swish: .03, extra: 2, late: { ot: 3, basket: 3, gold: 4, board: 2 }, need: n => n < 3 ? [40, 50, 50][n] : 75 + 5 * (n - 3) }, // the 1st costs 40, the 2nd and 3rd 50, the 4th 75, then 5 more each time
];
const scoringFor = day => day === undefined ? SCORING.at(-1) : SCORING.filter(s => s.from <= day).at(-1);
function paysFor(R, i) { const s = R.s, p = s.late && R.mode === "clock" && overtimeNo(R) >= s.late.ot ? s.late : s; return i.hop && p.board ? p.board : i.k === "gold" ? p.gold : p.basket; }
/* Survival: stages with no clock. Make 20 to clear one. Miss 3 in one stage and the run is over, so a stage is 22 balls at most; a new stage starts the count again. Each stage is played, and checked, by itself, so a run can stop between two and go on later. A whistle or a brick in the net is a miss too, ice only freezes the hoop, and a block covers the rim until the next ball has bounced off it.
   Every stage is played with the mini bucket and its small balls. Stage 1 is plain and slow. Then each twist comes alone: whistles, the bumper, banks off the walls, bricks and ice. Stages 7, 8 and 9 mix two and stage 10 mixes three. After 10 the same climb starts over, faster each time, with other mixes and two bumpers, and a fourth object, the block, which has stage 11 to itself and then joins the mixes. Every 10th stage is the toughest, under red lights on a shaking court. The day's seed decides the mixes.
   There are no points here: R.score is simply how many balls were caught, and the board goes by the stage first. cross: how many balls of a stage cut across the court on their way down.
   fall: ticks to reach the rim. gap: ticks between balls. rest: the pause for the title card. small: how big the mini bucket and its balls are. v: goes up whenever a change here means a run under way can't go on. */
const SURVIVAL = { v: 5, stages: 99, makes: 20, balls: 22, again: .86, cross: 4, misses: 3, fall: 165, gap: 84, rest: 80, small: .7, longest: 60 * 90 };
/* How slow each stage runs: 1 is the times in SURVIVAL, and less is faster. A mix of two has a pace for stages 7 and 9, then a faster one for stage 8, so the hardest mix sits between two easier ones.
   They were set by playing thousands of stages with a casual and a good player. Of all their tries, about 97 in 100 clear stage 1, 92 to 76 clear stages 2 to 6, then 64, 50, 58 and 25. */
const TWISTS = ["whistle", "bounce", "walls", "brick", "ice"], LATER = "block", HAZARDS = ["whistle", "brick", "ice", LATER];
const PACES = { "": [1.5], whistle: [1.45], bounce: [1.5], walls: [1.35], brick: [1.3], ice: [1.22], "whistle+bounce": [1.4, 1.28], "whistle+walls": [1.09, 1.01], "whistle+brick": [1.16, 1.02], "whistle+ice": [1.16, 1.06], "bounce+walls": [1.19, 1.04], "bounce+brick": [1.4, 1.26], "bounce+ice": [1.4, 1.25], "walls+brick": [1.16, 1.04], "walls+ice": [1.11, 1.02], "brick+ice": [1.11, 1.03], "whistle+bounce+walls": [.83], "whistle+bounce+brick": [.92], "whistle+bounce+ice": [.94], "whistle+walls+brick": [.82], "whistle+walls+ice": [.85], "bounce+walls+brick": [.85], "bounce+walls+ice": [.94], "bounce+brick+ice": [.92], "walls+brick+ice": [.83],
  block: [1.4], "whistle+block": [1.14, 1.05], "bounce+block": [1.36, 1.16], "walls+block": [1.11, 1], "brick+block": [1.16, 1], "ice+block": [1.08, 1.02], "bounce+walls+block": [.85], "walls+ice+block": [.83], "whistle+bounce+block": [.94], "bounce+ice+block": [.94], "bounce+brick+block": [.88], "whistle+walls+block": [.85], "walls+brick+block": [.85] };
const paceOf = (tw, L) => { const p = PACES[tw.join("+")]; return L % 10 === 7 ? p[1] : p[0]; };
/* The pace of each stretch: ticks to fall, ticks between drops, then the share of whistles, bricks and ice. The fifth one is the last five seconds, and overtimes speed up from there.
   Everything but gold falls straight down until overtime. From then on things slant and wiggle, more so in each one. */
const PACE = [[142, 52, .14, 0, 0], [120, 45, .13, .08, 0], [101, 38, .12, .11, .06], [86, 32, .13, .14, .08], [68, 27, .14, .16, .09]];
const LAST = HOOP.quarter * HOOP.quarters * HOOP.tps; // when the fourth quarter ends
const LONGEST = HOOP.tps * 240;
/* Survival has no quarters, so its lights, crowd and music build up over ten stages, and only every 10th gets the red lights, the shaking and the overtime music. */
const redStage = R => R.lev % 10 === 9;
const overtimeNo = R => R.mode === "survival" ? redStage(R) ? 6 : 0 : R.t < LAST ? 0 : 1 + Math.floor((R.t - LAST) / (HOOP.more * HOOP.tps));
const quarterOf4 = R => R.mode === "survival" ? redStage(R) ? 5 : 1 + Math.floor(R.lev % 10 / 2) : R.t >= LAST ? 5 : 1 + Math.floor(R.t / (HOOP.quarter * HOOP.tps)); // 5 = overtime
const paceNo = R => R.mode === "survival" ? redStage(R) ? 4 : Math.floor(R.lev % 10 / 2.5) : R.t >= LAST - HOOP.rush * HOOP.tps ? 4 : quarterOf4(R) - 1;
const seedNo = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
function dice(R) { R.r = R.r + 0x6D2B79F5 | 0; let t = Math.imul(R.r ^ R.r >>> 15, 1 | R.r); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
const newRound = (seed, day, mode, from) => { // from: where a Survival run stands, the stage and what came before it
  const s = scoringFor(day), live = mode === "survival"; return { mode: live ? "survival" : "clock", s, lev: 0, miss: 0, size: live ? SURVIVAL.small : 1, lid: false, plan: [], from: 0, pads: [], cost: s.need(0), r: seedNo(seed) | 0, seed: seedNo(seed), t: 0, end: live ? SURVIVAL.longest : LAST, x: .5, cold: 0, items: [], next: 40, mark: s.need(0), score: 0, extra: 0, ot: 0, streak: 0, top: 0, runs: 0, caught: 0, boards: 0, over: false, ev: [], ...(live && from && carryOf(from)) }; };
const carryOf = r => Object.fromEntries(["lev", "score", "streak", "top", "runs", "caught", "boards", "extra"].map(k => [k, r[k] || 0]));
const swing = v => { v %= 2; return v < 1 ? 4 * v * (1 - v) : -4 * (v - 1) * (2 - v); };
const placeOf = (i, t) => { const u = (t - i.t0) / i.T, k = Math.min(u, 1), x = i.sx + (i.lx - i.sx) * k; // u reaches 1 at the rim
  if (i.path) { const n = Math.min(t - i.t0, i.path.length - 1), [a, b] = i.path[Math.max(0, Math.floor(n))], over = Math.max(0, t - i.t0 - i.T); return { u, x: a, y: b + over * i.vy }; } // a bouncing ball follows its own path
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
/* ---------- Survival's stages. Each one is laid out from the seed and its number before the first ball falls, so everyone who plays that seed gets exactly the same one. ---------- */
const die = (seed, n) => ({ r: Math.imul((seed ^ Math.imul(n + 1, 0x9E3779B1)) >>> 0, 0x85EBCA6B) ^ (seed >>> 13) });
const shuffled = (a, d) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(dice(d) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const mixes = (pool, n) => n ? pool.flatMap((k, i) => mixes(pool.slice(i + 1), n - 1).map(m => [k, ...m])) : [[]];
function twistsOf(seed, L) { // L counts from 0, and the day's seed picks the mixes. No pair comes twice in 40 stages. From the second ten on there is always a mix with the block
  const n = Math.floor(L / 10), at = L % 10; if (at < 6) return at ? [TWISTS[at - 1]] : n ? [LATER] : [];
  const some = shuffled(mixes(TWISTS, 2), die(seed, 3)), moving = m => m.includes("bounce") || m.includes("walls");
  if (at < 9) return (n ? shuffled([[shuffled(TWISTS, die(seed, 4))[(n - 1) % 5], LATER], some[3 + (n * 2 - 2) % 7], some[3 + (n * 2 - 1) % 7]], die(seed, 20 + n)) : some)[at - 6];
  const one = shuffled(mixes(TWISTS, 3).filter(moving), die(seed, 5)), two = shuffled(mixes(TWISTS, 2).filter(moving), die(seed, 6)); return n % 2 ? [...two[(n - 1) / 2 % two.length], LATER] : one[n / 2 % one.length];
}
const canReach = (dx, dt, size, push) => dx <= HOOP.clean * size * 1.5 + HOOP.speed / HOOP.tps * dt * push; // from one landing place to the next
/* A bouncing stage: soft pads hang in the court, and balls bounce off them, off the walls and off each other. Only + - * and / here, so every browser and the server get the same paths.
   Places are in court widths, and a height counts TALL times that, about the shape of the court on a phone. */
const TALL = 1.34, FAT = .056, PAD = .075, EDGE = .06; // how big a ball and a pad are, and how close to the side a ball gets before it banks off the wall
function fly(balls, pads, longest, size = 1) { // the path of every ball, or null when one hangs around too long
  const P = balls.map(b => ({ ...b, x: b.x0, y: -.06, path: [], hits: 0, T: 0 })), end = Math.max(...P.map(p => p.at)) + longest;
  const knock = (p, dx, dy, q) => { const dd = dx * dx + dy * dy, v = (p.vx - (q ? q.vx : 0)) * dx + (p.vy - (q ? q.vy : 0)) * TALL * dy; if (v >= 0 || !dd) return; const k = (q ? 1 : 1.86) * v / dd; p.vx -= k * dx; p.vy -= k * dy / TALL; p.hits++; if (q) { q.vx += k * dx; q.vy += k * dy / TALL; q.hits++; } };
  for (let t = 0; t <= end; t++) { let busy = false;
    for (const p of P) { if (p.T || t < p.at) { busy = busy || !p.T; continue; } busy = true; p.path.push([p.x, p.y]); if (p.y >= HOOP.line) { p.T = t - p.at; continue; } p.vy += p.g; p.x += p.vx; p.y += p.vy; if (p.x < EDGE * size && p.vx < 0 || p.x > 1 - EDGE * size && p.vx > 0) p.vx = -p.vx;
      for (const d of pads) { const dx = p.x - d.x, dy = (p.y - d.y) * TALL, far = FAT * size + PAD; if (dx * dx + dy * dy < far * far) knock(p, dx, dy); } }
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const p = P[i], q = P[j]; if (p.T || q.T || t < p.at || t < q.at || p.y < 0 || q.y < 0) continue; const dx = p.x - q.x, dy = (p.y - q.y) * TALL; if (dx * dx + dy * dy < 4 * FAT * FAT * size * size) knock(p, dx, dy, q); }
    if (!busy) return P; }
  return null;
}
function layStage(seed, L) {
  const V = SURVIVAL, tw = twistsOf(seed, L), ten = Math.floor(L / 10), d = die(seed, 100 + L), has = k => tw.includes(k), size = V.small, bad = HAZARDS.filter(has); let pace = paceOf(tw, L); for (let n = L; n > 9; n -= 10) pace = Math.max(.3, pace * V.again); let fall = V.fall * pace, gap = V.gap * pace;
  if (has("bounce")) gap *= 1.2; const push = Math.min(.9, .5 + .04 * L); // how much of the hoop's speed a stage may ask for
  const fair = all => { const s = [...all].sort((a, b) => a.land - b.land); return s.every((a, i) => !i || (a.land - s[i - 1].land >= Math.min(12, gap * .6) && canReach(Math.abs(a.lx - s[i - 1].lx), a.land - s[i - 1].land, size, push))); };
  let set = [], pads = [], at = 0;
  if (has("bounce")) { const x = .24 + dice(d) * .2, low = dice(d) < .5, one = !ten; pads = one ? [{ x: .32 + dice(d) * .36, y: .46 }] : [{ x, y: low ? .55 : .38 }, { x: x + .3 + dice(d) * .14, y: low ? .38 : .55 }]; let keep = [];
    for (let n = 0, miss = 0; n < V.balls;) { const p = pads[Math.floor(dice(d) * pads.length)], bank = has("walls") && n % 3 === 1, aim = !bank && miss % 14 < 9 && !(one && (L < 6 ? n % 2 : n % 3 === 2)), T = fall * (.96 + dice(d) * .1), left = dice(d) < .5, a = .12 + dice(d) * .5, x0 = EDGE * size + a, b = { at: Math.round(at), x0: bank ? (left ? x0 : 1 - x0) : aim ? Math.max(.08, Math.min(.92, p.x + (dice(d) - .5) * .2)) : .1 + dice(d) * .8, vx: bank ? (left ? -1 : 1) * (a + .08 + dice(d) * .55) / T : (dice(d) - .5) * .5 / T, vy: .276 / T, g: 1.288 / (T * T) };
      const P = fly([...keep, b], pads, Math.round(fall * 2.6), size), ok = P && (!aim || P[n].hits) && fair(P.map(q => ({ land: q.at + q.T, lx: q.x })));
      if (ok) { keep.push(b); n++; miss = 0; set = P; at += gap * (.88 + dice(d) * .24); } else if (++miss % 14 === 0) at += Math.max(4, gap * .25); }
    set = set.map(p => ({ k: "ball", at: p.at, T: p.T, land: p.at + p.T, lx: p.x, sx: p.x, path: p.path, vy: p.vy, w: 0, n: 2 })); }
  else if (has("walls")) { for (let n = 0, miss = 0; n < V.balls;) { // two in three come off a wall once, and the rest fall straight. They pass through each other, so every bank can be read
      const e = EDGE * size, T = fall * (.96 + dice(d) * .1), bank = n % 3 !== 2, left = dice(d) < .5, a = .12 + dice(d) * .5, z = .08 + dice(d) * .55, x0 = bank ? e + a : .1 + dice(d) * .8, b = { at: Math.round(at), x0: left || !bank ? x0 : 1 - x0, vx: bank ? (left ? -1 : 1) * (a + z) / T : 0, vy: .276 / T, g: 1.288 / (T * T) }, P = fly([b], [], Math.round(fall * 2), size);
      if (P && fair([...set, P[0]].map(q => ({ land: q.at + q.T, lx: q.x })))) { set.push(P[0]); n++; miss = 0; at += gap * (.88 + dice(d) * .24); } else if (++miss % 14 === 0) at += Math.max(4, gap * .25); }
    set = set.map(p => ({ k: "ball", at: p.at, T: p.T, land: p.at + p.T, lx: p.x, sx: p.x, path: p.path, vy: p.vy, w: 0, n: 2 })); }
  else for (let n = 0, miss = 0; n < V.balls;) { const T = fall * (.94 + dice(d) * .12), b = { k: "ball", at: Math.round(at), T, land: at + T, lx: .1 + dice(d) * .8, w: 0, n: 2 }; b.sx = b.lx;
      if (!fair([...set, b])) { if (++miss % 12 === 0) at += Math.max(3, gap * .2); continue; }
      if (ten) { const wild = Math.min(.8, .2 + .05 * (L - 9)); if (dice(d) < wild) b.sx = Math.max(.06, Math.min(.94, b.lx + (dice(d) - .5) * .7)); if (dice(d) < wild) b.w = (.05 + dice(d) * .06) * (b.lx < .2 || b.lx > .8 ? .5 : 1); }
      set.push(b); n++; at += gap * (.88 + dice(d) * .24); }
  if (bad.length) { const end = at, want = L % 10 < 6 ? 9 : 7 + 3 * bad.length; for (let n = 0, go = 0; n < want && go < 600; go++) { const k = n < bad.length ? bad[n] : bad[Math.floor(dice(d) * bad.length)], T = fall * (.9 + dice(d) * .2) * (k === "brick" ? .68 : 1), a = Math.round(dice(d) * end), lx = .1 + dice(d) * .8, land = a + T; // bricks are heavy, so they fall faster
      if (pads.every(p => Math.abs(p.x - lx) > PAD + FAT) && set.every(i => Math.abs(i.land - land) > (i.k === "ball" ? 18 : 10) || (i.k === "ball" && Math.abs(i.lx - lx) > HOOP.clean * 2 + .03))) { set.push({ k, at: a, T, land, lx, sx: lx, w: 0, n: 2 }); n++; } } } // never through a bumper, on top of a ball, or where the hoop has to be for one
  if (L && !pads.length && !has("walls")) for (const i of shuffled(set.filter(i => i.k === "ball"), d).slice(0, V.cross)) { i.sx = i.lx < .5 ? Math.min(.96, i.lx + .42 + dice(d) * .4) : Math.max(.04, i.lx - .42 - dice(d) * .4); }
  for (const i of set) i.a = dice(d) * 6 - 3; return { tw, size, pads, set: set.sort((a, b) => a.at - b.at || a.lx - b.lx) };
}
function startStage(R, L) { const P = layStage(R.seed, L); R.lev = L; R.miss = 0; R.tw = P.tw; R.size = P.size; R.pads = P.pads; R.plan = P.set; R.from = R.t + SURVIVAL.rest; R.balls = []; R.cold = 0; R.lid = false; R.ev.push({ k: "stage", n: L + 1, tw: P.tw }); }
function stepStage(R) { // drops whatever is due
  while (R.plan.length && R.t >= R.from + R.plan[0].at) { const i = R.plan.shift(); R.items.push({ ...i, t0: R.t, hop: 0, no: R.lev * 50 + R.plan.length }); }
}
const makesOf = R => (R.balls || []).filter(Boolean).length;
function clearStage(R) { R.cleared = R.over = true; R.done = R.lev + 1 >= SURVIVAL.stages; R.ev.push({ k: "cleared", n: R.lev + 1, done: R.done }); }
function strike(R, x, k) { R.miss++; R.ev.push({ k: "strike", n: R.miss, x, from: k }); if (R.miss >= SURVIVAL.misses) R.over = true; }
function bounce(R, i, off, high) { // off the rim, up, and down again on the side it hit. high: off the plexiglass, so it goes up further and leaves more time to save it
  if (R.mode === "survival") { R.r = die(R.seed, 1e5 + i.no * 4 + i.hop).r; i.path = null; } // the same ball off the same side always bounces the same way
  const side = off < 0 ? -1 : 1, far = .13 + dice(R) * .13; let to = i.lx + side * far; if (to < .07 || to > .93) to = i.lx - side * (far + .08);
  i.hop++; i.spin = (i.spin || 0) + i.a * (R.t - i.t0) / 60; i.sx = i.lx; i.lx = to; i.t0 = R.t; i.T = (high ? 70 : 44) + dice(R) * 12; i.h = (high ? .42 : .26) + dice(R) * .14; R.ev.push({ k: high ? "blocked" : "rim", x: i.sx });
}
function stepRound(R, want) { // one sixtieth of a second
  if (R.over) return R; const live = R.mode === "survival", q0 = quarterOf4(R) + overtimeNo(R), m = HOOP.speed / HOOP.tps; R.t++; R.ev = [];
  if (R.cold > 0) R.cold--; else R.x += Math.max(-m, Math.min(m, want - R.x)); if (live) { if (!R.tw) startStage(R, R.lev); stepStage(R); } else if (R.t >= R.next && R.t < R.end) drop(R);
  for (const i of R.items) { if (R.over) break; if (i.done || placeOf(i, R.t).u < 1) continue; const off = i.lx - R.x, d = Math.abs(off);
    if (!good(i)) { i.done = true; if (d >= HOOP.clean * R.size) continue; i.hit = true; const c = live ? 0 : Math.min(R.score, HOOP.cost[i.k]), was = R.streak; R.score -= c; R.streak = 0; if (i.k === "ice") R.cold = HOOP.freeze; if (i.k === LATER) R.lid = true; R.ev.push({ k: i.k, x: i.lx, pts: -c, bad: true, was }); if (live && HOOP.cost[i.k]) strike(R, i.lx, i.k); continue; }
    if (R.lid && d < HOOP.rim * R.size) { R.lid = false; bounce(R, i, off, true); continue; }
    if (d >= HOOP.clean * R.size && d < HOOP.rim * R.size && i.hop < HOOP.hops) { bounce(R, i, off); continue; }
    i.done = true; if (d >= HOOP.clean * R.size) { R.ev.push({ k: "miss", x: i.lx, was: R.streak }); R.streak = 0; if (live) { R.balls.push(0); strike(R, i.lx, "miss"); } continue; }
    const swish = !i.hop && d < R.s.swish * R.size, more = swish && !live ? R.s.extra : 0, pts = live ? 1 : paysFor(R, i) + more; R.extra += more + (i.hop && R.s.board ? pts : 0); i.hit = true; if (live) R.balls.push(swish ? 2 : 1); R.score += pts; R.caught++; if (i.hop) R.boards++; R.streak++; R.top = Math.max(R.top, R.streak); R.ev.push({ k: i.k, x: i.lx, pts, back: i.hop > 0, ...(swish && { swish }) }); if (live && makesOf(R) >= SURVIVAL.makes) clearStage(R);
    if (!live && R.streak % HOOP.run === 0) { R.score += HOOP.runPays; R.runs++; R.ev.push({ k: "run", n: R.streak, pts: HOOP.runPays }); }
    if (!live && R.score - R.extra >= R.mark) { R.ot++; R.cost = R.s.need(R.ot); R.mark += R.cost; R.end += HOOP.more * HOOP.tps; R.ev.push({ k: "time" }); } }
  R.items = R.items.filter(i => !i.hit && R.t - i.t0 < i.T * 1.3);
  if (R.over || R.t >= R.end || (!live && R.t >= LONGEST)) R.over = true; else if (live) return R; else if (quarterOf4(R) + overtimeNo(R) !== q0) R.ev.push({ k: "quarter", n: quarterOf4(R) + Math.max(0, overtimeNo(R) - 1) }); else if (R.t === LAST - HOOP.rush * HOOP.tps) R.ev.push({ k: "rush" });
  return R;
}
/* Moves are kept as "ticks since the last change . place in thousandths", in base 36, then "|" and the length of the round. */
const newMoves = () => ({ s: [], at: 0, x: 500 });
function noteMove(M, t, want) { const x = Math.round(Math.max(0, Math.min(1, want)) * 1000); if (t % 2 === 0 && x !== M.x) { M.s.push((t - M.at).toString(36) + "." + x.toString(36)); M.at = t; M.x = x; } return M.x / 1000; }
const packMoves = (M, t) => M.s.join(",") + "|" + t.toString(36);
function replay(seed, text, day, mode, from) { // null when the moves make no sense
  const m = /^([0-9a-z.,]*)\|([0-9a-z]{1,4})$/.exec(String(text)); if (!m) return null; const end = parseInt(m[2], 36); if (end > (mode === "survival" ? SURVIVAL.longest : LONGEST)) return null;
  const list = m[1] ? m[1].split(",").map(p => p.split(".").map(n => parseInt(n, 36))) : []; let at = 0; for (const p of list) { if (p.length !== 2 || !(p[0] >= 0) || !(p[1] >= 0 && p[1] <= 1000)) return null; p[0] = at += p[0]; }
  const R = newRound(seed, day, mode, from); let i = 0, x = .5; while (R.t < end && !R.over) { while (i < list.length && list[i][0] <= R.t) x = list[i++][1] / 1000; stepRound(R, x); } return R;
}
/* How far a Survival run got, as one number for the board: the stage it reached, which is one more than the last one cleared. */
const stageOf = R => R.lev + 1 + (R.cleared ? 1 : 0);
const stageText = n => n > SURVIVAL.stages ? `All ${SURVIVAL.stages}` : `Stage ${n}`;
const roundSum = R => ({ score: R.score, caught: R.caught, top: R.top, runs: R.runs, boards: R.boards, ticks: R.t, ot: R.ot, ...(R.mode === "survival" && { mode: R.mode, lev: stageOf(R), tw: R.tw || [], stage: R.lev + 1, cleared: !!R.cleared, done: !!R.done }) });
const LOGO = "";
/* ---------- Art. Everything is drawn here in code, on a 200 x 200 grid. ---------- */
const INK = "#16232B";
const S5 = `stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"`;
const P = (d, f, w = 5) => `<path d="${d}" fill="${f}" ${w === 5 ? S5 : w ? S5.replace('"5"', `"${w}"`) : ""}/>`;
const E = (x, y, rx, ry, f, w = 5) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}" ${w ? S5.replace('"5"', `"${w}"`) : ""}/>`;
const R = (x, y, w, h, r, f, s = 5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${s ? S5.replace('"5"', `"${s}"`) : ""}/>`;
const L = (d, c = INK, w = 5) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const limb = (d, c, w = 10) => L(d, INK, w + 9) + L(d, c, w);
const T = (t, s) => `<g transform="${t}">${s}</g>`;
const M = s => s + T("translate(200 0) scale(-1 1)", s);               // draws a shape and its mirror image
const shade = d => `<path d="${d}" fill="${INK}" opacity=".13"/>`;
const shine = d => `<path d="${d}" fill="#fff" opacity=".45"/>`;
const eye = (x, y, r = 11, dx = 2, dy = 1) => E(x, y, r, r * 1.15, "#fff", 4) + `<circle cx="${x + dx}" cy="${y + dy}" r="${r * .56}" fill="${INK}"/><circle cx="${x + dx + r * .2}" cy="${y + dy - r * .25}" r="${r * .2}" fill="#fff"/>`;
const eyes = (x, y, r = 11, gap = 22, dy = 1) => eye(x - gap, y, r, 2, dy) + eye(x + gap, y, r, -2, dy);
const dot = (x, y, r = 7) => `<ellipse cx="${x}" cy="${y}" rx="${r * .85}" ry="${r}" fill="${INK}"/><circle cx="${x + r * .3}" cy="${y - r * .4}" r="${r * .32}" fill="#fff"/>`;
const dots = (x, y, r = 7, gap = 22) => dot(x - gap, y, r) + dot(x + gap, y, r);
const blush = (x, y, gap = 34, c = "#FF6B7F") => `<ellipse cx="${x - gap}" cy="${y}" rx="8" ry="5" fill="${c}" opacity=".5"/><ellipse cx="${x + gap}" cy="${y}" rx="8" ry="5" fill="${c}" opacity=".5"/>`;
const smile = (x, y, w = 14) => L(`M${x - w} ${y} Q${x} ${y + w * .9} ${x + w} ${y}`);
const grin = (x, y, w = 16) => P(`M${x - w} ${y} H${x + w} Q${x + w - 1} ${y + w * 1.15} ${x} ${y + w * 1.15} Q${x - w + 1} ${y + w * 1.15} ${x - w} ${y}Z`, "#7A1F33", 4.5) + `<ellipse cx="${x}" cy="${y + w * .9}" rx="${w * .5}" ry="${w * .28}" fill="#FF7E8E"/>`;
const star = (x, y, r, f, w = 4) => P(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .48 : r; return (i ? "L" : "M") + (x + q * Math.cos(a)).toFixed(1) + " " + (y + q * Math.sin(a)).toFixed(1); }).join("") + "Z", f, w);
const spark = (x, y, r, f = "#fff") => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${f}"/>`;
const ball = (x, y, r, f = "#F58A3C", w = 1) => T(`translate(${x} ${y}) scale(${r / 20})`, E(0, 0, 20, 20, f, 5 * w) + L("M-20 0H20M0-20V20M-14-14Q-4 0-14 14M14-14Q4 0 14 14", INK, 3.5 * w) + shine("M-12-10Q-6-17 2-16Q-6-13-10-7Z"));
const blossom = (x, y, r, f) => T(`translate(${x} ${y})`, [0, 72, 144, 216, 288].map(a => T(`rotate(${a})`, E(0, -r * .62, r * .42, r * .5, f, 3))).join("") + `<circle r="${r * .3}" fill="#FFD23F" stroke="${INK}" stroke-width="3"/>`);

const wheel = (x, y, r, f = "#C9D6DB") => E(x, y, r, r, INK) + E(x, y, r * .45, r * .45, f, 3);
const leg = (x, y, p, w = 16, h = 184) => P(`M${x} ${y} L${x + 2} ${h - 8} H${x + w - 1} L${x + w + 3} ${y}Z`, p.a) + P(`M${x} ${h - 13} H${x + w + 1} L${x + w + 3} ${h} H${x - 2}Z`, p.d);

const DRAW = {
  bos: p => limb("M102 110 Q104 156 132 186", p.d, 7) + [45, 135, 225, 315].map(r => T(`rotate(${r} 100 88)`, P("M100 88 Q62 66 66 34 Q72 12 100 26 Q128 12 134 34 Q138 66 100 88Z", p.a) + shine("M76 44 Q75 28 88 28 Q80 36 82 50Z") + L("M100 80V46", p.b, 5))).join("") + E(100, 88, 6, 6, p.b, 4),
  bkn: p => R(34, 14, 132, 92, 9, p.a) + R(70, 42, 60, 46, 4, "none", 5) + R(92, 88, 16, 20, 3, p.d) + NETS(100, 112, .89, "back") + `<path d="M52 112A48 11 0 0 1 148 112" fill="none" stroke="${INK}" stroke-width="15"/><path d="M52 112A48 11 0 0 1 148 112" fill="none" stroke="${p.c}" stroke-width="7"/>` + NETS(100, 112, .89, "front") + `<path d="M52 112A48 11 0 0 0 148 112" fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="round"/><path d="M52 112A48 11 0 0 0 148 112" fill="none" stroke="${p.c}" stroke-width="7" stroke-linecap="round"/>`,
  nyc: p => limb("M100 56 Q98 34 112 18", p.d, 6) + P("M104 46 Q112 16 154 18 Q148 52 104 46Z", p.c) + L("M112 40 Q126 30 142 26", INK, 3) + P("M100 58 Q70 38 42 56 Q16 80 28 128 Q42 182 78 186 Q92 186 100 180 Q108 186 122 186 Q158 182 172 128 Q184 80 158 56 Q130 38 100 58Z", p.a)
    + `<path d="M34 142 V128 H46 V112 H58 V126 H66 V98 H72 L77 86 L82 98 H86 V120 H93 V84 H97 L100 62 L103 84 H107 V112 H116 V96 H130 V122 H138 V106 H150 V126 H164 L160 148 Q148 184 122 184 Q108 184 100 178 Q92 184 78 184 Q48 182 34 142Z" fill="${p.b}"/>` + `<path d="M100 58 Q70 38 42 56 Q16 80 28 128 Q42 182 78 186 Q92 186 100 180 Q108 186 122 186 Q158 182 172 128 Q184 80 158 56 Q130 38 100 58Z" fill="none" ${S5}/>` + shine("M40 100 Q36 74 56 66 Q48 80 50 98Z"),
  phi: p => limb("M100 168V182", p.d, 8) + E(100, 184, 13, 11, p.d) + R(28, 16, 144, 26, 8, p.d) + L("M44 29H72M86 24H112M130 31H152", INK, 2.500) + R(84, 38, 32, 20, 5, p.a)
    + P("M58 74 Q62 54 100 54 Q138 54 142 74 Q146 128 170 152 Q178 170 160 172 H40 Q22 170 30 152 Q54 128 58 74Z", p.a) + shine("M71 76 Q75 66 85 66 Q80 104 66 132 Q61 134 61 128 Q70 100 71 76Z") + shade("M124 57 Q140 62 142 74 Q146 128 170 152 Q176 168 160 172 H130 Q134 116 124 57Z")
    + L("M62 84 Q100 94 142 84M38 150 Q100 166 162 150", INK, 4) + L("M112 172 L104 152 L114 138 L103 122 L111 106", INK, 6),
  tor: p => limb("M84 134 L70 154 L82 176 H98", p.a[0] === "#" ? p.d : p.a, 13) + (p.a[0] === "#" ? "" : `<path d="M84 134 L70 154 L82 176 H98" fill="none" stroke="${INK}" stroke-opacity=".3" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`) + P("M4 78 Q30 112 66 98 Q96 84 118 96 L134 74 Q130 38 160 34 Q194 36 196 56 L194 62 L164 70 Q156 88 150 110 Q140 142 108 146 Q66 150 40 128 Q14 112 4 78Z", p.a) + P("M160 66 L192 72 Q190 82 176 84 Q160 84 154 78Z", p.a) + `<path d="M162 66 L193 62 L190 73 L160 72Z" fill="#fff"/>` + L("M160 70 L166 74 L171 68 L176 75 L181 67 L186 74 L192 66", INK, 3)
    + `<path d="M150 108 Q138 138 108 141 Q80 144 58 132 Q92 130 118 116 Q138 104 142 84 Q152 90 150 108Z" fill="${p.b}"/>` + L("M44 104 L50 120M62 101 L68 118M82 95 L86 112M102 94 L106 108M26 100 L34 114", p.c, 7) + L("M4 78 Q30 112 66 98 Q96 84 118 96 L134 74 Q130 38 160 34", INK, 5) + E(158, 50, 6.500, 7.500, "#FFE04A", 3.500) + E(160, 50, 2, 5, INK, 0) + L("M148 40 L166 44", INK, 4.500) + E(186, 50, 2.500, 2, INK, 0)
    + limb("M138 112 L158 122 L152 136", p.a, 7) + L("M150 138 L144 146M154 138 L158 146", INK, 4) + limb("M104 134 Q124 144 112 158 L122 178 H138", p.a, 13) + L("M134 184 L144 182M124 184 L130 185", "#fff", 4),
  chi: p => L("M22 92 Q-6 74 6 50", INK, 10) + L("M22 92 Q-6 74 6 50", p.a, 4) + P("M4 54 Q-6 38 8 28 Q20 40 14 54Z", p.d) + [["M52 126 L36 148 L44 172", 1], ["M124 132 L140 152 L128 172", 1]].map(([d]) => { const e = d.match(/([\d.]+) ([\d.]+)$/); return limb(d, mix(p.a, "#000000", .22), 14) + P(`M${+e[1] - 11} ${+e[2] - 2} h22 l3 14 h-28Z`, p.d); }).join("")
    + P("M16 100 Q18 74 52 74 Q72 76 88 58 Q120 34 148 60 Q164 82 158 112 Q150 142 116 142 Q92 140 78 132 Q56 146 34 140 Q14 130 16 100Z", p.a) + shade("M18 112 Q40 128 78 118 Q120 134 159 100 Q156 142 116 142 Q92 140 78 132 Q56 146 34 140 Q18 132 18 112Z") + shine("M34 88 Q44 80 60 82 Q48 88 42 98Z") + [["M34 126 L20 150 L30 174"], ["M104 130 L92 154 L104 174"]].map(([d]) => { const e = d.match(/([\d.]+) ([\d.]+)$/); return limb(d, p.a, 14) + P(`M${+e[1] - 11} ${+e[2] - 2} h22 l3 14 h-28Z`, p.d); }).join("")
    + P("M96 62 Q104 34 132 38 Q156 42 160 66 Q150 70 146 64 Q142 78 132 68 Q124 80 116 68 Q106 74 96 62Z", p.d) + P("M128 86 Q144 66 172 78 Q190 92 194 118 Q196 142 178 148 Q160 148 154 132 Q134 116 128 86Z", p.a) + P("M134 84 Q118 74 112 84 Q118 100 138 98Z", p.a) + P("M140 80 Q124 58 142 36 Q142 56 160 68 L156 82Z", p.b) + P("M168 78 Q190 72 190 44 Q206 72 184 92Z", p.b) + P("M160 128 Q178 116 194 124 Q198 144 180 150 Q162 150 160 128Z", p.b) + E(186, 131, 3, 3.500, INK, 0) + E(171, 133, 3, 3.500, INK, 0) + L("M170 146 Q168 162 180 162 Q190 160 188 146", INK, 8) + L("M170 146 Q168 162 180 162 Q190 160 188 146", p.c, 3) + dot(156, 102, 6) + L("M144 90 L164 97", INK, 6) + L("M-2 190H22M52 192H84M122 190H160", "#fff", 5),
  cle: p => { const sword = a => T(`rotate(${a} 100 104)`, R(95.500, -4, 9, 156, 2, p.d) + L("M100 6V146", "#fff", 2.500) + P("M78 152 Q80 134 100 134 Q120 134 122 152Z", "#FFC93C") + R(72, 150, 56, 9, 4.500, "#FFC93C") + R(94, 158, 12, 28, 4, "#7A4A24") + E(100, 190, 8, 8, "#FFC93C")); return sword(50) + sword(-50) + T("translate(17 24) scale(.8)",
    P("M112 76 Q88 40 120 18 Q160 -6 190 14 Q200 30 186 48 Q178 38 166 42 Q176 56 160 70 Q152 58 144 64 Q146 82 130 90Z", p.c) + L("M122 78 Q124 42 166 22", INK, 3.500)
    + P("M58 112 Q54 62 78 60 Q88 72 102 72 Q118 72 126 60 Q148 64 144 112 Q100 124 58 112Z", p.a) + shine("M68 100 Q64 78 78 72 Q74 84 78 102Z") + P("M57 98 Q100 112 145 98 V114 Q100 128 57 114Z", p.b) + R(88, 101, 26, 22, 3, "#FFC93C") + R(95, 107, 12, 10, 1, p.b, 3.500)
    + P("M14 96 Q2 116 22 126 Q60 148 104 146 Q160 146 186 118 Q196 98 180 84 Q176 104 144 112 Q100 128 58 114 Q24 110 14 96Z", p.a) + shade("M12 114 Q60 140 104 138 Q158 138 188 106 Q190 114 186 118 Q160 146 104 146 Q60 148 22 126 Q14 122 12 114Z")); },
  det: p => T("translate(-7 26) scale(1.07 .92)", L("M-4 98H22M-8 116H14M-2 134H10", "#fff", 5) + P("M12 150 Q8 122 14 112 L20 98 H34 L40 108 Q56 104 66 96 L86 74 Q92 68 104 68 H122 Q132 68 140 76 L160 98 Q186 102 192 116 L194 146 Q194 152 186 152 H14Z", p.a) + P("M20 98 L14 92 H42 L40 108 H22Z", p.a) + P("M72 98 L90 80 Q94 76 102 76 H106 V100 H74Z", "#BFEAF7") + P("M114 76 H120 Q128 76 134 82 L150 100 H114Z", "#BFEAF7") + shine("M84 94 L96 79 H102 L90 97Z") + P("M154 97 L158 88 H178 L184 102Z", INK, 4)
    + `<path d="M14 118 H190 L191 127 H13Z" fill="${p.b}"/>` + shade("M12 134 H193 L194 146 Q194 152 186 152 H14 Q11 142 12 134Z") + L("M110 104V146M112 112H122M66 104 Q60 126 70 146", INK, 3) + R(182, 110, 13, 12, 5, p.c, 4) + R(6, 114, 11, 14, 3, "#F2503B", 4) + R(178, 138, 20, 12, 5, p.d, 4) + R(2, 138, 20, 12, 5, p.d, 4) + L("M12 150 Q8 122 14 112 L20 98M192 116 L194 146", INK, 5) + [50, 152].map(x => E(x, 152, 26, 26, INK, 0) + E(x, 152, 15, 15, p.d, 0) + [0, 72, 144, 216, 288].map(a => T(`rotate(${a} ${x} 152)`, L(`M${x} 152V140`, INK, 5))).join("") + E(x, 152, 5, 5, "#fff", 3)).join("")),
  ind: p => T("rotate(-9 150 60)", R(142, 6, 7, 96, 3, p.d) + `<g transform="translate(66 8)">` + R(0, 0, 76, 48, 3, "#fff") + `<g fill="${INK}">` + Array.from({ length: 24 }, (_, i) => (i % 6 + Math.floor(i / 6)) % 2 ? "" : `<rect x="${1 + i % 6 * 12.400}" y="${1 + Math.floor(i / 6) * 11.600}" width="12.400" height="11.600"/>`).join("") + "</g></g>")
    + P("M8 98 H40 V112 H8Z", p.c) + L("M22 112V132", INK, 7) + P("M12 146 Q14 128 44 126 L74 124 Q82 106 104 106 Q112 108 114 122 L156 132 Q188 138 196 154 H12Z", p.a) + P("M82 124 Q88 112 102 112 Q108 114 108 124Z", INK) + E(98, 104, 12, 12, p.c) + P("M98 100 H111 V108 H100Z", "#BFEAF7", 3.500) + `<path d="M116 126 L156 134 Q180 139 190 150 H128Z" fill="${p.b}"/>` + L("M12 146 Q14 128 44 126 L74 124M114 122 L156 132 Q188 138 196 154 H12Z", INK, 5)
    + P("M164 156 H198 V166 H160Z", p.c) + wheel(46, 154, 27, p.d) + wheel(146, 156, 24, p.d) + L("M-2 172 H12M176 178 H196", INK, 4),
  mke: p => leg(62, 116, p, 10) + leg(114, 116, p, 10) + P("M36 110 Q24 98 30 88 Q44 90 48 104Z", "#fff") + P("M36 112 Q44 96 72 98 Q98 100 112 90 L138 106 Q132 134 108 136 Q74 140 52 136 Q34 130 36 112Z", p.a) + `<path d="M50 132 Q76 124 104 128 Q122 126 130 116 Q128 132 108 134 Q74 138 50 132Z" fill="${p.b}"/>` + leg(44, 122, p, 10) + leg(124, 120, p, 10)
    + limb("M134 44 Q112 40 108 8M118 34 Q98 34 88 18M111 22 L124 6", p.c, 5) + limb("M142 44 Q166 40 170 6M158 34 Q180 32 188 14M168 20 L154 6", p.c, 5) + P("M106 112 Q112 80 120 62 L150 72 Q148 100 140 124 Q118 130 106 112Z", p.a) + `<path d="M140 78 L147 76 Q146 100 138 121 Q132 124 126 122 Q138 102 140 78Z" fill="${p.b}"/>` + P("M118 62 Q120 42 142 44 L172 60 Q182 68 176 76 Q160 82 142 80 Q120 80 118 62Z", p.a) + P("M124 52 Q104 52 94 40 Q112 32 132 46Z", p.b) + E(177, 68, 6, 5.500, INK, 0) + dot(145, 58, 5) + L("M170 75 Q164 72 158 73", INK, 3) + [[62, 110], [76, 114], [90, 108], [72, 104]].map(([x, y]) => E(x, y, 3, 3, p.b, 0)).join(""),
  atl: p => P("M14 166 Q40 158 100 160 Q160 158 190 150 L192 164 Q150 178 100 176 Q50 180 16 180Z", "#8A5A34") + L("M40 168H78M120 168H150", INK, 3)
    + P("M66 126 L34 190 L52 186 L58 198 L72 184 L84 192 L98 146Z", p.d) + L("M62 170 L56 184M78 164 L72 178", p.b, 5)
    + P("M112 70 Q150 82 146 124 Q140 158 108 162 Q80 158 74 130Z", p.b) + L("M122 100L126 108M134 112L136 120M116 122L120 130M128 134L130 142M112 142L116 150", p.a, 5) + P("M120 60 Q74 58 50 100 Q36 128 40 164 L58 152 L62 166 L78 148 L84 160 L96 138 Q124 116 126 82Z", p.a) + L("M58 152 Q58 130 70 112M78 148 Q80 126 92 108M96 138 Q100 122 106 112", INK, 3.500) + shine("M96 74 Q72 82 60 106 Q76 94 100 84Z")
    + P("M96 78 Q88 22 134 16 Q170 16 176 48 Q172 66 158 72 Q140 92 118 90 Q102 90 96 78Z", p.a) + `<path d="M126 66 Q140 58 158 62 L156 72 Q140 90 121 88 Q116 78 126 66Z" fill="${p.b}"/>` + L("M96 78 Q88 22 134 16 Q170 16 176 48M158 72 Q140 92 118 90 Q102 90 96 78", INK, 5) + P("M156 42 Q182 34 194 54 Q200 70 188 82 Q184 68 158 68Z", p.c) + L("M160 57 Q176 58 184 64", INK, 3) + E(168, 49, 2.500, 2, INK, 0) + E(142, 46, 9, 9, "#FFE04A", 4) + E(143.500, 46, 4, 4.500, INK, 0) + L("M126 32 L156 41", INK, 7)
    + limb("M110 158V166", p.c, 8) + limb("M126 156V166", p.c, 8) + L("M102 166 L100 174M110 168V176M118 168V176M126 168V176M134 166L136 174", INK, 5),
  clt: p => P("M96 70 Q52 2 24 22 Q12 52 84 92Z", p.b) + P("M108 70 Q104 -4 140 4 Q166 28 124 86Z", p.b) + L("M84 74 Q56 38 36 34M116 70 Q122 34 136 20", "#9CCFE4", 3.500) + L("M84 112 Q58 122 52 142 L40 146M98 120 Q82 138 84 158 L76 168M72 98 Q44 102 32 118 L22 118", INK, 6)
    + P("M106 92 Q142 84 164 110 Q184 140 182 186 Q144 186 118 160 Q92 132 106 92Z", p.a) + `<path d="M124 90 Q136 90 146 96 Q132 122 108 136 Q102 126 101 116 Q118 108 124 90ZM156 104 Q166 114 172 126 Q152 148 128 164 Q120 158 114 150 Q142 134 156 104ZM176 138 Q181 154 181 168 Q170 178 160 182 Q148 178 140 173 Q164 160 176 138Z" fill="${p.c}"/>` + L("M106 92 Q142 84 164 110 Q184 140 182 186 Q144 186 118 160 Q92 132 106 92Z") + P("M174 178 L198 200 L184 170Z", INK)
    + E(98, 94, 25, 23, p.c) + shine("M84 90 Q88 78 100 78 Q92 84 90 94Z") + limb("M52 62 Q44 40 24 46", p.c, 2) + limb("M64 54 Q66 32 48 24", p.c, 2) + E(64, 78, 28, 25, p.a) + P("M42 74 Q48 58 64 66 Q66 84 54 90 Q42 88 42 74Z", INK) + spark(52, 74, 6) + L("M40 62 L68 62", INK, 5) + L("M46 98 L36 106M58 102 L52 112", INK, 6),
  mia: p => P("M98 4 Q110 34 138 56 Q150 48 148 30 Q186 74 178 124 Q170 184 100 188 Q30 184 22 124 Q20 90 46 62 Q48 82 60 86 Q66 38 98 4Z", p.a) + P("M102 58 Q112 82 132 96 Q142 94 144 82 Q162 118 152 144 Q142 178 100 180 Q56 178 48 142 Q46 118 62 98 Q68 114 78 114 Q80 82 102 58Z", p.c, 0) + P("M102 104 Q110 122 124 132 Q134 158 118 172 Q110 180 100 180 Q74 180 72 154 Q72 142 80 132 Q86 142 92 138 Q92 120 102 104Z", p.b, 0) + P("M102 140 Q112 154 110 166 Q108 176 100 177 Q88 176 88 164 Q90 156 96 156 Q98 148 102 140Z", p.d, 0) + E(28, 54, 5, 7, p.c, 4) + E(170, 24, 5, 7, p.c, 4) + E(70, 22, 4, 6, p.c, 4),
  orl: p => T("rotate(-7 100 110)", P("M58 132 Q56 70 50 22 Q100 8 150 22 Q144 70 142 132 Q100 146 58 132Z", p.a) + E(100, 21, 50, 9, mix(p.a, "#000000", .25)) + shine("M64 40 L76 42 L79 98 L70 96Z") + shade("M128 28 L149 25 Q144 70 142 132 Q134 136 124 138Z") + P("M57 106 Q100 122 143.500 106 L142 134 Q100 148 58 134Z", p.c) + P("M10 138 Q14 122 56 128 Q100 144 144 128 Q186 122 190 138 Q184 164 100 166 Q16 164 10 138Z", p.a) + shade("M14 146 Q60 158 100 158 Q142 158 186 146 Q178 164 100 166 Q22 164 14 146Z"))
    + L("M112 188 L188 154", INK, 16) + L("M112 188 L188 154", p.d === "#FFD94A" ? "#33404A" : INK, 7) + L("M172 161 L188 154M112 188 L124 183", "#fff", 7) + star(26, 74, 13, p.d) + star(178, 64, 16, p.d) + star(170, 112, 8, p.d) + spark(22, 34, 10) + spark(188, 26, 9) + spark(36, 108, 7),
  dcx: p => P("M54 154 Q70 74 116 10 Q138 0 158 22 Q160 38 142 34 Q132 32 130 44 Q138 100 146 154Z", p.a) + shade("M118 10 Q138 0 158 22 Q160 38 142 34 Q132 32 130 44 Q138 100 146 154 H116 Q124 80 118 10Z") + P("M4 160 Q16 136 54 142 Q100 156 146 142 Q184 136 196 160 Q188 188 100 190 Q12 188 4 160Z", p.a) + shade("M8 168 Q60 180 100 180 Q140 180 192 168 Q180 189 100 190 Q20 189 8 168Z") + L("M58 142 Q100 156 143 142", p.d, 12) + L("M57 135 Q100 149 142 135M57 150 Q100 164 145 150", INK, 4)
    + star(92, 108, 13, p.c) + star(116, 68, 9, p.c) + P("M122 100 Q112 108 120 118 Q130 122 134 112 Q124 112 122 100Z", p.c, 4) + spark(80, 76, 7, p.c) + star(28, 60, 12, p.c) + star(178, 92, 13, p.c) + spark(40, 104, 10) + spark(172, 54, 9),
  den: p => P("M22 118 L42 72 L84 34 L126 28 L166 62 L182 112 L160 156 L108 174 L52 164Z", p.a) + P("M42 72 L84 34 L98 74 L62 104Z", p.b, 0) + P("M84 34 L126 28 L134 66 L98 74Z", mix(p.a, p.b, .5), 0) + P("M182 112 L160 156 L108 174 L124 132 L158 104Z", p.c, 0) + P("M52 164 L22 118 L62 104 L76 140Z", mix(p.a, p.c, .35), 0) + L("M42 72 L62 104 L98 74 L84 34M98 74 L134 66 L126 28M134 66 L158 104 L166 62M158 104 L182 112M158 104 L124 132 L108 174M124 132 L98 74M124 132 L76 140 L52 164M76 140 L62 104 L22 118", INK, 3) + L("M22 118 L42 72 L84 34 L126 28 L166 62 L182 112 L160 156 L108 174 L52 164Z")
    + P("M8 176 L16 154 L38 148 L54 166 L46 186 L18 188Z", p.a) + L("M16 154 L28 168 L54 166M28 168 L18 188", INK, 3) + P("M144 180 L152 158 L176 152 L194 170 L184 188 L156 190Z", p.a) + L("M152 158 L168 172 L194 170M168 172 L156 190", INK, 3) + spark(70, 56, 15) + spark(26, 44, 11) + spark(176, 36, 13) + spark(146, 92, 8),
  msp: p => limb("M146 140 Q192 140 184 92", p.a, 18) + L("M184 100 L184 90", "#fff", 14) + P("M52 162 Q48 116 100 112 Q152 116 148 162Z", p.a) + P("M76 164 Q74 128 100 122 Q126 128 124 164Z", p.b) + M(P("M50 58 Q38 20 48 2 Q78 18 88 46Z", p.a) + `<path d="M58 46 Q50 26 54 15 Q70 26 76 42Z" fill="${p.d}"/>`)
    + P("M34 96 L48 84 Q46 44 100 40 Q154 44 152 84 L166 96 L150 104 L156 118 L136 122 Q118 142 100 142 Q82 142 64 122 L44 118 L50 104Z", p.a) + P("M58 100 Q72 82 90 94 Q100 100 110 94 Q128 82 142 100 Q140 116 126 120 Q114 138 100 138 Q86 138 74 120 Q60 116 58 100Z", p.b, 0) + `<path d="M92 42H108L104 78H96Z" fill="${p.d}"/>` + M(P("M66 88 Q78 76 90 90 Q78 98 66 88Z", "#FFD94A", 4)) + E(80, 88, 3.500, 5, INK, 0) + E(120, 88, 3.500, 5, INK, 0) + E(100, 110, 11, 8, INK, 0) + L("M100 116V122M88 123 Q94 130 100 122 Q106 130 112 123", INK, 4)
    + R(14, 154, 172, 32, 15, p.c) + E(172, 170, 14, 16, "#F0CFA0") + E(172, 170, 7, 8, "none", 3) + L("M34 164H72M50 176H104M112 164H146", INK, 3) + M(P("M66 144 Q64 164 78 166 Q94 164 90 142Z", p.b)) + L("M74 158V165M82 158V165M118 158V165M126 158V165", INK, 3),
  okc: p => P("M110 104 L62 154 H92 L74 200 L144 136 H110 L132 104Z", p.c) + P("M44 122 Q8 120 10 86 Q14 60 40 62 Q38 22 78 18 Q108 14 120 38 Q152 24 166 54 Q196 58 192 92 Q188 122 156 122Z", p.a) + shade("M44 122 Q8 120 10 90 Q36 108 66 98 Q92 112 120 98 Q156 110 192 88 Q188 122 156 122Z") + `<path d="M34 78 Q36 68 48 68 Q48 34 76 28 Q60 44 62 72 Q46 72 34 78Z" fill="${p.b}"/>` + L("M34 138 L26 154M54 140 L42 164M160 138 L152 154M178 134 L166 158M36 172 L30 184", INK, 11) + L("M34 138 L26 154M54 140 L42 164M160 138 L152 154M178 134 L166 158M36 172 L30 184", p.d, 5),
  pdx: p => P("M8 190 Q60 158 104 176 Q150 158 194 190Z", p.d) + `<path d="M92 190 Q96 178 84 170 Q100 166 116 172 Q108 180 122 190Z" fill="#F2DDB0"/>` + [[28, 176, 1.05], [176, 176, .9]].map(([x, y, k]) => T(`translate(${x} ${y}) scale(${k})`, R(-5, -8, 10, 14, 1, "#7A4A24", 4) + P("M0 -84 L-18 -52 H-9 L-24 -26 H-13 L-28 -4 H28 L13 -26 H24 L9 -52 H18Z", p.d, 4.500))).join("")
    + R(90, 6, 20, 168, 5, p.a) + P("M40 20 H146 L176 44 L146 68 H40Z", p.b) + P("M160 78 H54 L24 102 L54 126 H160Z", p.b) + L("M52 32H66M54 57H64M130 90H148M128 116H146", p.a, 4) + `<path d="M84 50V38H112V28L134 44L112 60V50Z" fill="${p.a}"/><path d="M116 108V96H88V86L66 102L88 118V108Z" fill="${p.a}"/>` + [[50, 44], [148, 102]].map(([x, y]) => E(x, y, 3, 3, INK, 0)).join("") + P("M86 4 Q100 -4 114 4 L110 14 H90Z", p.d, 4.500),
  slc: p => T("rotate(8 100 100)", L("M36 34 L60 20 Q80 14 84 36 L94 128 Q98 162 122 162 Q150 160 150 126 L152 88", INK, 37) + L("M36 34 L60 20 Q80 14 84 36 L94 128 Q98 162 122 162 Q150 160 150 126 L152 88", p.a, 26) + L("M80 46 L89 124", p.b, 6) + P("M132 96 Q134 66 108 50 Q152 34 194 48 Q172 68 172 98Z", p.a) + E(151, 49, 40, 11, p.d) + L("M36 34 L16 46", INK, 17) + L("M36 34 L22 42", INK, 12) + L("M26 40 L44 30", p.b, 8)
      + [[78, 62], [81, 84], [84, 106], [89, 128]].map(([x, y]) => E(x, y, 9, 8, p.c, 4)).join("") + [[108, 154], [128, 156], [146, 138]].map(([x, y]) => E(x, y, 7.500, 7, p.c, 4)).join("") + E(152, 112, 8, 8, p.c, 4)),
  sfo: p => P("M100 6 Q58 2 40 34 Q30 54 34 84 L52 80 Q52 50 78 38 H122 Q148 50 148 80 L166 84 Q170 54 160 34 Q142 2 100 6Z", p.c) + L("M100 8V34M80 9L84 34M60 17L70 40M46 32L60 50M120 9L116 34M140 17L130 40M154 32L140 50M36 56L54 64M164 56L146 64", INK, 3.500)
    + P("M42 102 Q40 36 100 34 Q160 36 158 102 Q160 142 146 176 Q136 190 122 190 L114 178 V132 Q136 124 146 104 Q124 92 110 104 L108 132 H92 L90 104 Q76 92 54 104 Q64 124 86 132 V178 L78 190 Q64 190 54 176 Q40 142 42 102Z", p.a) + `<path d="M54 104 Q76 92 90 104 L92 132 H86 Q64 124 54 104ZM146 104 Q124 92 110 104 L108 132 H114 Q136 124 146 104ZM86 132H114V180L100 192L86 180Z" fill="${INK}"/>` + P("M91 78 Q100 72 109 78 L107 138 Q100 146 93 138Z", p.b) + L("M48 96 Q74 76 92 92M152 96 Q126 76 108 92", p.b, 7) + shine("M56 78 Q62 52 86 46 Q72 60 68 80Z") + shade("M128 42 Q160 54 158 102 Q160 142 146 176 Q138 188 128 190 Q150 120 128 42Z") + M([[62, 170], [55, 150], [52, 130]].map(([x, y]) => E(x, y, 3.500, 3.500, p.d, 0)).join("")),
  lax: p => L("M52 20V140M100 6V140M146 24V140M160 132 L196 104", INK, 7) + P("M100 2 L124 9 L100 16Z", "#F2673A", 4) + [[52, 26, 22], [52, 58, 27], [52, 90, 30], [100, 20, 25], [100, 54, 30], [100, 88, 34], [146, 30, 20], [146, 60, 24], [146, 90, 27]].map(([x, y, w]) => P(`M${x - w * .8} ${y} H${x + w * .8} Q${x + w * 1.15} ${y + 14} ${x + w * .9} ${y + 28} H${x - w * .9} Q${x - w * .6} ${y + 14} ${x - w * .8} ${y}Z`, p.b, 4.500)).join("") + P("M164 118 L192 106 L166 78Z", p.b, 4.500)
    + P("M14 124 Q30 134 60 134 H150 Q176 132 188 120 Q184 164 156 172 H48 Q22 164 14 124Z", p.a) + L("M22 142 Q70 150 180 142", p.b, 5) + shade("M20 150 Q100 160 180 150 Q172 168 156 172 H48 Q26 166 20 150Z") + P("M-4 172 Q8 156 22 168 Q36 156 50 168 Q64 156 78 168 Q92 156 106 168 Q120 156 134 168 Q148 156 162 168 Q176 156 190 168 Q200 160 204 172 Q200 192 180 192 H20 Q0 192 -4 172Z", p.c) + L("M24 180H54M88 182H122M150 180H172", "#fff", 4),
  hwd: p => `<circle cx="100" cy="100" r="88" fill="#FFE59A"/>` + E(132, 62, 17, 17, "#FFB13B") + P("M14 88 L48 40 L72 72 L96 34 L128 80 L150 58 L186 92Z", "#8C8FC4") + `<path d="M48 40 L36 57 L46 54 L52 60 L59 55ZM96 34 L84 53 L94 50 L100 57 L110 54Z" fill="#fff"/>` + `<path d="M12 90 H188 Q190 150 140 178 Q100 198 60 178 Q10 150 12 90Z" fill="${p.a}"/>` + L("M34 108H70M112 102H150M52 164H92M124 150H160M30 132H48", p.b, 5) + L("M12 90H188", INK, 4) + `<circle cx="100" cy="100" r="88" fill="none" ${S5.replace('"5"', '"6"')}/>`
    + [[30, 96, 1], [54, 92, .8], [170, 96, 1], [148, 91, .75]].map(([x, y, k]) => T(`translate(${x} ${y}) scale(${k})`, R(-4, -8, 8, 12, 1, "#7A4A24", 4) + P("M0 -60 L-15 -34 H-8 L-20 -8 H20 L8 -34 H15Z", p.d, 4.500))).join("") + P("M38 118 Q48 128 100 128 Q152 128 162 118 Q160 148 134 150 H66 Q40 148 38 118Z", p.c) + L("M52 138H148", "#fff", 5) + L("M84 124H116", INK, 4) + limb("M124 96 L88 154", "#E9B878", 4) + T("translate(84 160) rotate(32)", E(0, 0, 7, 13, "#E9B878", 4.500)),
  phx: p => T("translate(100 88)", Array.from({ length: 12 }, (_, i) => T(`rotate(${i * 30})`, P(i % 2 ? "M-11 -58 L0 -80 L11 -58Z" : "M-13 -56 L0 -92 L13 -56Z", p.c))).join("")) + E(100, 88, 52, 52, p.a) + shine("M62 80 Q68 54 92 48 Q74 62 74 86Z") + P("M6 164 Q50 140 96 158 Q148 138 194 164 V180 Q194 190 182 190 H18 Q6 190 6 180Z", "#E9A66B") + L("M28 174H58M96 178H128M150 172H174", "#C67F48", 4)
    + limb("M44 122 H34 Q26 122 26 112 V98", p.d, 11) + limb("M56 134 H70 Q78 134 78 124 V112", p.d, 11) + P("M42 168 V94 Q42 82 51 82 Q60 82 60 94 V168Z", p.d) + L("M51 94V106M51 118V130M51 142V152", "#BFF0CF", 3.500),
  sac: p => P("M22 160 Q8 172 22 184 Q100 196 178 184 Q192 172 178 160 Q100 148 22 160Z", p.c) + M(E(18, 172, 8, 10, "#FFE27A")) + P("M44 96 Q100 40 156 96 L150 150 H50Z", p.c) + P("M34 158 L16 56 L62 92 L100 22 L138 92 L184 56 L166 158 Q100 174 34 158Z", p.a) + `<path d="M36 142 Q100 158 164 142 L166 158 Q100 174 34 158Z" fill="${p.b}"/>` + L("M37 138 Q100 154 163 138", INK, 4) + shine("M34 80 L50 94 L56 130 L44 126Z") + L("M34 158 L16 56 L62 92 L100 22 L138 92 L184 56 L166 158 Q100 174 34 158Z") + E(100, 20, 11, 11, p.d) + E(16, 54, 9, 9, p.d) + E(184, 54, 9, 9, p.d) + P("M100 86 L116 108 L100 132 L84 108Z", p.d) + shine("M100 92 L92 108 L100 108Z") + E(62, 118, 8, 9, p.c) + E(138, 118, 8, 9, p.c) + spark(48, 30, 10) + spark(154, 26, 12),
  dal: p => { const hoof = (d, c) => { const e = d.match(/([\d.]+) ([\d.]+)$/); return limb(d, c, 11) + E(+e[1], +e[2] + 4, 8, 6, p.d); }; return P("M36 90 Q12 76 4 98 Q-6 126 10 146 Q14 128 24 128 Q22 112 42 110Z", p.c) + hoof("M58 118 L38 142 L18 156", p.a) + hoof("M124 122 L152 134 L178 126", p.a) + P("M30 98 Q36 78 66 82 Q96 88 116 74 L146 94 Q142 126 116 130 Q84 128 62 132 Q32 128 30 98Z", p.a) + hoof("M50 118 L54 148 L36 170", p.a) + hoof("M114 122 L138 150 L160 156", p.a)
      + P("M100 98 Q108 66 126 40 L158 52 Q152 86 142 106 Q116 120 100 98Z", p.a) + P("M122 42 Q124 20 146 22 Q162 26 172 42 L192 64 Q196 76 184 80 Q172 82 164 72 Q150 70 140 66 Q122 60 122 42Z", p.a) + P("M136 24 L136 4 L150 20Z", p.a) + P("M144 12 Q124 8 116 24 Q98 28 100 46 Q84 52 88 70 Q74 76 78 92 Q94 94 102 86 Q110 78 108 70 Q120 64 118 54 Q130 46 128 38 Q144 34 146 22Z", p.c) + dot(154, 44, 5.500) + E(186, 70, 2.500, 3, INK, 0) + P("M160 32 L170 46 L178 60 L170 60 L158 42Z", p.b, 0) + L("M8 182H46M66 186H112M140 178H172", "#fff", 5); },
  hou: p => T("rotate(38 100 100)", P("M82 158 Q80 192 100 208 Q120 192 118 158Z", "#F2503B") + P("M90 158 Q90 180 100 190 Q110 180 110 158Z", "#FFE04A", 0) + M(P("M66 104 Q36 122 38 164 L70 148Z", p.d)) + P("M100 -10 Q146 34 138 104 Q136 134 124 156 H76 Q64 134 62 104 Q54 34 100 -10Z", p.a) + shade("M104 -6 Q146 34 138 104 Q136 134 124 156 H106 Q124 80 104 -6Z") + P("M100 -10 Q124 12 132 40 Q100 52 68 40 Q76 12 100 -10Z", p.c) + E(100, 76, 20, 20, p.d) + E(100, 76, 11, 11, "#E4FBFF", 3.500) + L("M64 116 Q100 128 136 116", p.c, 8) + P("M94 122 H106 V170 H94Z", p.d)) + spark(30, 40, 12) + spark(172, 164, 10) + spark(22, 96, 7) + spark(150, 186, 6),
  mem: p => M(P("M62 98 Q26 96 18 52 Q20 34 38 38 Q54 44 58 66 L82 86Z", p.a) + L("M20 42 L12 30M28 37 L24 23M38 38 L38 24", INK, 8) + L("M20 42 L12 30M28 37 L24 23M38 38 L38 24", "#fff", 3) + P("M58 158 Q46 188 60 190 H88 Q94 176 88 160Z", p.a) + L("M62 188V182M72 189V182", INK, 3.500)) + P("M48 128 Q48 80 100 78 Q152 80 152 128 Q150 176 100 178 Q50 176 48 128Z", p.a) + E(100, 134, 32, 34, p.b, 0)
    + M(E(62, 24, 15, 15, p.a) + E(63, 26, 7, 7, p.b, 0)) + P("M50 56 Q50 12 100 12 Q150 12 150 56 Q150 98 100 100 Q50 98 50 56Z", p.a) + P("M70 66 Q74 46 100 46 Q126 46 130 66 Q132 94 100 96 Q68 94 70 66Z", p.b) + E(100, 53, 12, 8.500, INK, 0) + P("M80 68 H120 Q122 90 100 90 Q78 90 80 68Z", "#7A1F33", 4) + `<path d="M84 69 L88 78 L93 69ZM107 69 L112 78 L116 69Z" fill="#fff"/>` + E(100, 85, 9, 4, "#FF7E8E", 0) + dots(100, 40, 6, 24) + L("M64 26 L86 34M136 26 L114 34", INK, 6),
  nol: p => limb("M80 150V174M102 150V174", p.c, 6) + P("M52 176 H128 V190 H52Z", "#A8683C") + P("M8 122 Q2 108 14 104 Q30 88 60 88 Q100 86 116 62 Q100 44 114 24 Q130 8 150 20 Q162 32 156 50 Q148 66 140 84 Q142 142 92 152 Q42 156 8 122Z", p.a) + P("M4 124 Q22 92 66 96 Q102 100 108 116 Q92 134 66 134 Q44 142 4 124Z", p.b) + L("M34 116 Q58 122 86 116M24 122 Q44 132 64 126", p.d, 4) + P("M4 124 L20 108 Q30 118 44 134 Q22 134 4 124Z", p.d)
    + P("M148 42 Q194 76 198 120 Q180 126 160 112 Q140 96 142 62Z", p.c) + `<path d="M148 58 Q160 98 194 116 Q178 120 162 108 Q144 92 146 66Z" fill="#FFD27A"/>` + P("M146 36 Q160 34 170 50 Q194 84 200 122 Q170 98 148 54Z", p.c) + P("M112 22 Q102 14 94 18 Q100 26 98 32 Q106 36 114 32Z", p.d, 4) + dot(136, 34, 5.500) + E(148, 44, 0, 0, INK, 0),
  sat: p => P("M58 14 Q74 26 92 22 Q112 14 128 16 L124 96 Q128 118 160 128 Q196 138 198 162 L196 172 H84 L80 190 H48 L46 150 Q58 100 54 60Z", p.a) + shade("M110 18 L128 16 L124 96 Q128 118 160 128 Q196 138 198 162 H96 Q124 130 110 18Z") + P("M46 172 H84 L80 190 H48Z", p.d) + P("M84 164 H198 L197 175 H86Z", p.d) + P("M58 14 Q74 26 92 22 Q112 14 128 16 L127 38 Q112 34 92 42 Q74 46 57 36Z", p.b) + P("M66 30 H76 V52 H66ZM108 26 H118 V48 H108Z", p.d, 4)
    + L("M92 56 Q76 66 82 84 Q92 92 92 106 Q92 92 104 84 Q110 66 92 56ZM70 70 Q66 96 80 116M116 66 Q116 92 104 116", p.b, 5) + L("M130 146 Q150 134 176 146M138 156 Q154 148 170 156", p.b, 5) + shine("M66 58 L74 58 Q74 84 68 108 L62 112 Q68 84 66 58Z") + L("M46 142 Q72 154 116 134", INK, 15) + L("M46 142 Q72 154 116 134", p.c, 7) + E(116, 134, 9, 9, "#FFC93C") + L("M46 144 L28 148", INK, 13) + L("M46 144 L28 148", p.c, 5) + T("translate(18 150)", P(Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, r = i % 2 ? 10 : 22; return (i ? "L" : "M") + (r * Math.cos(a)).toFixed(1) + " " + (r * Math.sin(a)).toFixed(1); }).join("") + "Z", p.c, 4) + E(0, 0, 4, 4, INK, 0)),
};

/* ---------- Coloring for each rarity ---------- */
const hex2hsl = h => { let [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)); const H = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [H * 60, s, l]; };
const hsl2hex = (h, s, l) => { h = (h % 360 + 360) % 360; const f = n => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }; return "#" + f(0) + f(8) + f(4); };
const turn = (hex, deg, sat = 1, li = 0) => { const [h, s, l] = hex2hsl(hex); return hsl2hex(h + deg, Math.min(1, s * sat), Math.max(0, Math.min(1, l + li))); };
const mix = (a, b, t) => a[0] !== "#" ? a : "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
/* Legendaries are drawn in gold. Rares sit in a rainbow and pick up its colors. The platinum here is the night sky behind an uncommon foil. */
const grad = (id, stops, at) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ${at}>` + stops.map((c, i) => `<stop offset="${(i / (stops.length - 1)).toFixed(3)}" stop-color="${c}"/>`).join("") + "</linearGradient>";
const ACROSS = 'x1="0" y1="20" x2="200" y2="180"', CARD = 'x1="0" y1="0" x2="250" y2="350"';
const METAL = {
  gold: [["#C27A0C", "#FFC83A", "#FFF3BE", "#FFCB45", "#D98E12", "#FFD65E", "#FFF8DA", "#F2AE22", "#C27A0C"], ["#FFE9A6", "#FFFBEB", "#F9D568", "#FFF4CC", "#FFE08A"], ["#8F5206", "#F7B92C", "#FFF6CC", "#E79A14", "#FFE48A", "#A9640A", "#FFD24D", "#FFFAE0", "#C07A0E", "#FFD867", "#8F5206"]],
  platinum: [["#7FA6D8", "#D3E6FF", "#FFFFFF", "#BBD7F7", "#93B4E6", "#E3D6FF", "#FFFFFF", "#A9CBEF", "#7FA6D8"], ["#F2F8FF", "#FFFFFF", "#D6E3FA", "#FFFFFF", "#E8E0FF"], ["#5F7FB0", "#C9DEF8", "#FFFFFF", "#9FBCE6", "#F0E6FF", "#6E8FC2", "#D9E9FF", "#FFFFFF", "#8EADDC", "#E6F0FF", "#5F7FB0"]] };
const RAINBOW = ["#FF6F91", "#FF9F5A", "#FFE066", "#6FE3A1", "#5CC8FF", "#8C86FF", "#E77BFF", "#FF6F91"];
/* Shared once per page, because a card's own copy stops working when the first card that has it is on a hidden screen. */
const sharedDefs = () => `<svg id="paints" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${grad("rb", RAINBOW, CARD)}${grad("fo", ["#C3CED6", "#FFFFFF", "#DDE6EC", "#FFFFFF", "#AEBCC6", "#F4F8FA", "#FFFFFF", "#C3CED6"], CARD)}${grad("rb2", [...RAINBOW].reverse().map(x => mix(x, "#ffffff", .22)), 'x1="0" y1="330" x2="250" y2="40"')}`
  + ["gold", "platinum"].map(k => grad("m" + k + "a", METAL[k][0], ACROSS) + grad("m" + k + "b", METAL[k][1], ACROSS) + grad("m" + k + "f", METAL[k][2], CARD) + `<radialGradient id="m${k}g"><stop offset=".3" stop-color="${k === "gold" ? "#FFDF86" : "#C9DDFF"}"/><stop offset=".72" stop-color="${k === "gold" ? "#C98A1E" : "#5F7FC4"}" stop-opacity=".85"/><stop offset="1" stop-color="${k === "gold" ? "#6B4308" : "#26336A"}" stop-opacity=".5"/></radialGradient>`).join("") + `<radialGradient id="moon" gradientUnits="userSpaceOnUse" cx="125" cy="184" r="130"><stop offset="0" stop-color="#E6F0FF" stop-opacity=".95"/><stop offset=".45" stop-color="#A9C6FF" stop-opacity=".6"/><stop offset="1" stop-color="#5F7FC4" stop-opacity="0"/></radialGradient>` + SCENE_DEFS + "</defs></svg>";
let uid = 0; // every drawing gets its own clip names, for the same reason
/* A rare's main colors turn into a rainbow that keeps the light and dark of the original, with two bright glints. */
const sheen = (id, hex, top) => { const [, , l] = hex2hsl(hex), L = Math.max(.56, Math.min(top, l + .12)); return grad(id, [345, 20, 45, -1, 140, 190, 215, -1, 265, 310, 345].map(h => h < 0 ? "#FFFFFF" : hsl2hex(h, .88, L)), 'x1="42" y1="36" x2="160" y2="172"'); };
function paletteFor(c, r, key) { // base and uncommon are the same drawing
  if (r === "rare") return { a: `url(#${key}a)`, b: `url(#${key}b)`, c: c.c, d: c.d };
  if (r !== "legendary") return { a: c.a, b: c.b, c: c.c, d: c.d };
  const light = hex2hsl(c.a)[2] > .85; return { a: light ? "url(#mgoldb)" : "url(#mgolda)", b: light ? "url(#mgolda)" : "url(#mgoldb)", c: c.c, d: c.d };
}

/* ---------- The card: one 250 x 350 drawing ---------- */
const seeded = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ h >>> 15, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const rays = (cx, cy, n, r, f, o = 1) => `<g fill="${f}" opacity="${o}">` + Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, w = 3.1416 / n; return `<path d="M${cx} ${cy}L${(cx + r * Math.cos(a - w / 2)).toFixed(1)} ${(cy + r * Math.sin(a - w / 2)).toFixed(1)}L${(cx + r * Math.cos(a + w / 2)).toFixed(1)} ${(cy + r * Math.sin(a + w / 2)).toFixed(1)}Z"/>`; }).join("") + "</g>";
const stripes = (f, o, w = 26) => `<g stroke="${f}" stroke-width="${w}" opacity="${o}">` + [-200, -120, -40, 40, 120, 200, 280, 360].map(x => `<path d="M${x} 330L${x + 260} 0"/>`).join("") + "</g>";
const shadow = `<ellipse cx="125" cy="291" rx="96" ry="13" fill="${INK}" opacity=".16"/>`;
function backdrop(c, r, foil) { // fills the whole 250 x 350 card; the frame is drawn on top
  if (r === "base") return `<rect width="250" height="350" fill="${c.bg}"/>` + stripes("#fff", .28) + shadow;
  if (r === "uncommon" && foil) return `<rect width="250" height="350" fill="#0E1226"/>` + rays(125, 182, 36, 330, "#2C3B78", 1) + rays(125, 182, 12, 330, "url(#mplatinumf)", .34) + `<rect width="250" height="350" fill="url(#moon)"/>` + [[36, 72, 11], [216, 78, 13], [34, 288, 9], [214, 292, 10]].map(s => spark(...s)).join("");
  if (r === "uncommon") return `<rect width="250" height="350" fill="${c.bg2}"/>` + rays(125, 176, 14, 280, "#fff", .4) + shadow;
  if (r === "rare") { const rnd = seeded(c.id + "s"); return `<rect width="250" height="350" fill="url(#rb2)"/>` + rays(125, 176, 18, 320, "#fff", .32) + `<circle cx="125" cy="180" r="118" fill="#fff" opacity=".26"/><circle cx="125" cy="180" r="96" fill="#fff" opacity=".42"/><circle cx="125" cy="180" r="118" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/>`
    + Array.from({ length: 24 }, () => spark(Math.round(rnd() * 250), Math.round(54 + rnd() * 256), +(3 + rnd() * 6).toFixed(1))).join(""); }
  const k = "gold", dark = ["#17130C", "#3A2A0E"];
  return `<rect width="250" height="350" fill="${dark[0]}"/>` + rays(125, 182, 36, 330, dark[1], 1) + rays(125, 182, 12, 330, `url(#m${k}f)`, .34) + [116, 104].map((q, i) => `<circle cx="125" cy="182" r="${q}" fill="${i ? dark[0] : "none"}" stroke="url(#m${k}f)" stroke-width="${i ? 5 : 2}"/>`).join("") + `<circle cx="125" cy="182" r="101.500" fill="url(#m${k}g)"/>` + rays(125, 182, 24, 100, "#fff", .16);
}
const esc = s => String(s).replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const pips = (r, x, y) => Array.from({ length: RARITY[r].pips }, (_, i) => `<path d="M${x - i * 13} ${y}h10v17l-5-4.500l-5 4.500Z" fill="${RARITY[r].color}" stroke="${INK}" stroke-width="2.600" stroke-linejoin="round"/>`).join("");
const fit = (t, max, size) => Math.min(size, max / (t.length * .6)).toFixed(1);

/* City on top, bookmarks for rarity, the picture, and the card number. Nothing else. */
function cardSVG(id, foil) { // a foil has a silver rim around its usual border. An uncommon foil also gets the night sky
  if (rarityOf(id) === "secret") return secretSVG(id); if (rarityOf(id) === "story") return storySVG(id);
  const [cid, r] = id.split("-"), c = castById[cid], leg = r === "legendary", ink = INK, mk = "mgold", key = cid + r + ++uid;
  const frame = { base: "#E9C48B", uncommon: "#4FD6A0", rare: "url(#rb)", legendary: `url(#${mk}f)` }[r];
  const w = leg ? { y: 14, h: 322, x: 14, w: 222 } : foil ? { y: 46, h: 270, x: 16, w: 218 } : { y: 46, h: 270, x: 11, w: 228 }, k = leg ? 1 : 1.03;
  return `<svg class="cardsvg" viewBox="0 0 250 350" role="img" aria-label="${esc(`${c.city}, ${RARITY[r].label}${foil ? " foil" : ""}, card ${cardNo(id)}`)}">
${r === "rare" ? sheen(key + "a", c.a, .69) + sheen(key + "b", c.b, .82) : ""}<clipPath id="k${key}"><rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="12"/></clipPath>
<rect x="3" y="3" width="244" height="344" rx="20" fill="${foil ? "url(#fo)" : frame}" stroke="${INK}" stroke-width="6"/>${foil ? `<rect x="11" y="11" width="228" height="328" rx="13" fill="${frame}" stroke="${INK}" stroke-width="2"/>` : ""}${r === "rare" ? `<rect x="12" y="12" width="226" height="29" rx="9" fill="#fff" opacity=".78"/>` : ""}
<g clip-path="url(#k${key})">${backdrop(c, r, foil)}<g transform="translate(${(125 - 100 * k).toFixed(1)} ${leg ? 86 : 98}) scale(${k})">${DRAW[cid](paletteFor(c, r, key))}</g>${leg ? [[36, 72, 11], [216, 78, 13], [34, 296, 9], [214, 300, 10]].map(s => spark(...s)).join("") : ""}</g>
<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="12" fill="none" stroke="${INK}" stroke-width="4.500"/>
${leg ? `<rect x="14" y="14" width="222" height="38" rx="11" fill="url(#${mk}b)" stroke="${INK}" stroke-width="4"/><rect x="92" y="316" width="66" height="22" rx="11" fill="url(#${mk}b)" stroke="${INK}" stroke-width="4"/>` : ""}
<text x="${leg ? 24 : 20}" y="${leg ? 40 : 36}" class="ct" font-size="${fit(c.city, leg ? 136 : 166, 22)}" fill="${ink}">${esc(c.city)}</text>${pips(r, leg ? 216 : 218, leg ? 24 : 18)}
<text x="125" y="${leg ? 331.5 : 335}" class="cb" font-size="12.500" text-anchor="middle" fill="${ink}">${String(cardNo(id)).padStart(3, "0")}/${CARD_IDS.length}</text></svg>`;
}
const cardBack = (gold, u = ++uid) => `<svg class="cardsvg" viewBox="0 0 250 350" aria-hidden="true"><clipPath id="kback${u}"><rect x="14" y="14" width="222" height="322" rx="12"/></clipPath><rect x="3" y="3" width="244" height="344" rx="20" fill="#FEFFEF" stroke="${INK}" stroke-width="6"/>
<g clip-path="url(#kback${u})"><rect width="250" height="350" fill="${gold ? "#FFB515" : "#0D7959"}"/><g stroke="${gold ? "#FFD25E" : "#17916C"}" stroke-width="24">${[-260, -180, -100, -20, 60, 140, 220].map(x => `<path d="M${x} 360L${x + 280} 0"/>`).join("")}</g></g><rect x="14" y="14" width="222" height="322" rx="12" fill="none" stroke="${INK}" stroke-width="4.5"/>
<circle cx="125" cy="175" r="73" fill="#fff" stroke="${INK}" stroke-width="5"/><image href="${LOGO}" x="55" y="105" width="140" height="140"/>${spark(44, 52, 13, gold ? "#fff" : "#FFB515")}${spark(206, 298, 13, gold ? "#fff" : "#FFB515")}${spark(206, 52, 8, "#fff")}${spark(44, 298, 8, "#fff")}</svg>`;
/* The pack logo: a gold basketball on its way into the hoop, with an open book for a backboard. Tome's green and gold on every pack. */
/* A net: cords tied on all around the rim, crossing into diamonds on the way down to a narrower, open bottom. cx, cy and k place it. part: "back" is the far side, seen through the ball's side, "front" the near one. */
const NET_ROWS = [[54, 13, 0], [48, 11, 15], [40, 9, 31], [32.5, 7, 47], [28, 5.5, 63], [27, 5, 74]], TIES = 12; // how wide, how deep and how far down each row of knots is
function netPath(cx, cy, k, part) {
  const turn = [1, .8660254, .5, 0, -.5, -.8660254, -1, -.8660254, -.5, 0, .5, .8660254], half = [.9659258, .7071068, .2588190, -.2588190, -.7071068, -.9659258, -.9659258, -.7071068, -.2588190, .2588190, .7071068, .9659258]; // cosines of every 30 degrees, and of those halfway
  const spot = (r, n) => { n = (n + TIES) % TIES; const c = r % 2 ? half : turn, [w, d, y] = NET_ROWS[r]; return [cx + w * k * c[n], cy + (y + d * c[(n + 9) % TIES]) * k, c[(n + 9) % TIES]]; }; let out = "";
  for (let r = 0; r < NET_ROWS.length - 1; r++) for (let n = 0; n < TIES; n++) for (const m of r % 2 ? [n, n + 1] : [n, n - 1]) { const a = spot(r, n), b = spot(r + 1, m), near = a[2] + b[2] > -.02; if (part === "all" || near === (part === "front")) out += `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`; }
  return out;
}
const NETS = (cx, cy, k, part, color = "#fff") => part === "all" ? NETS(cx, cy, k, "back", color) + NETS(cx, cy, k, "front", color) : (d => part === "back" ? L(d, INK, 5 * k) + L(d, "#B9CBD3", 2.6 * k) : L(d, INK, 7.5 * k) + L(d, color, 3.8 * k))(netPath(cx, cy, k, part));
const HOOP_ART = (y, k) => NETS(100, 128, .89, "back") + `<path d="M52 128A48 12 0 0 1 148 128" fill="none" stroke="${INK}" stroke-width="17"/><path d="M52 128A48 12 0 0 1 148 128" fill="none" stroke="#E99A00" stroke-width="8"/>` + ball(100, y, k, "#FFB515", .48) + NETS(100, 128, .89, "front")
  + `<path d="M52 128A48 12 0 0 0 148 128" fill="none" stroke="${INK}" stroke-width="18" stroke-linecap="round"/><path d="M52 128A48 12 0 0 0 148 128" fill="none" stroke="#FFB515" stroke-width="8.500" stroke-linecap="round"/>`;
const CREST = P("M10 26Q56 8 100 32Q144 8 190 26L186 124Q142 108 100 130Q58 108 14 124Z", "#0D7959") + P("M22 16Q64 0 100 24Q136 0 178 16L175 110Q136 94 100 116Q64 94 25 110Z", "#FEFFEF") + L("M100 24V116", INK, 4) + shade("M100 24Q90 17 82 14L82 105Q92 110 100 116Z") + shade("M100 24Q110 17 118 14L118 105Q108 110 100 116Z")
  + L("M54 86V44Q78 38 100 50Q122 38 146 44V86", "#0D7959", 6) + HOOP_ART(92, 43);
/* Shot Clock's logo: the same hoop, with a glass backboard that reads 24 in place of the book. */
const CLOCK = `<g stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="-24" width="176" height="146" rx="12" fill="#E8622C" stroke="${INK}" stroke-width="5"/><rect x="24" y="-12" width="152" height="122" rx="5" fill="#EAF7F6" stroke="${INK}" stroke-width="4"/><path d="M36 100L74 -4H98L60 100Z" fill="#fff" opacity=".75"/><path d="M50 2H88V25H50V48H88M112 2V26H150M150 2V48" fill="none" stroke="#D8391B" stroke-width="12"/></g>` + HOOP_ART(98, 39);
const PACK_LOOK = { base: ["#C9973F", "#D9AC58", "#FEFFEF", "Base pack"], uncommon: ["#1FA877", "#35BC8B", "#D8FFE9", "Uncommon pack"], rare: ["#5B4BD1", "#7364E6", "#C9BEFF", "Rare pack"], legendary: ["#D98A00", "#F0A412", "#FFF1B0", "Legendary pack"],
   daily: ["#0D7959", "#14946D", "#FFB515", "Daily pack"], subscriber: ["#5B4BD1", "#7364E6", "#FF9CC2", "Premium pack"], hoop: ["#E8622C", "#F58145", "#FFE27A", CONFIG.GAME + " pack"], foilPack: ["#3A7BC8", "#5C9BE0", "#F4D7FF", "Foil pack"], held: ["#16232B", "#26394A", "#FFB515", "Bonus pack"], tale: ["#8C3FC4", "#FF6F91", "#FFE27A", "Storybook pack"] };
const packSVG = kind => { kind = { uncommonPack: "uncommon", rarePack: "rare", legendPack: "legendary" }[kind] || kind; const u = ++uid, [a, b, c, label] = PACK_LOOK[kind], zig = y => Array.from({ length: 21 }, (_, i) => `L${10 + i * 12} ${y + (i % 2 ? 7 : 0)}`).join("");
  return `<svg class="packsvg" viewBox="0 0 260 372" aria-hidden="true"><clipPath id="kp${u}"><path id="pp${u}" d="M10 8${zig(8)}V364${Array.from({ length: 21 }, (_, i) => `L${250 - i * 12} ${364 - (i % 2 ? 7 : 0)}`).join("")}Z"/></clipPath>
<g clip-path="url(#kp${u})"><rect width="260" height="372" fill="${a}"/><g stroke="${b}" stroke-width="26">${[-260, -170, -80, 10, 100, 190, 280].map(x => `<path d="M${x} 372L${x + 270} 0"/>`).join("")}</g><rect width="260" height="42" fill="#fff" opacity=".22"/><rect y="332" width="260" height="42" fill="#fff" opacity=".22"/><path d="M22 14V38M38 14V38M54 14V38M70 14V38M86 14V38M102 14V38M118 14V38M134 14V38M150 14V38M166 14V38M182 14V38M198 14V38M214 14V38M230 14V38M22 338V360M38 338V360M54 338V360M70 338V360M86 338V360M102 338V360M118 338V360M134 338V360M150 338V360M166 338V360M182 338V360M198 338V360M214 338V360M230 338V360" stroke="${INK}" opacity=".22" stroke-width="4"/>
${rays(130, 208, 16, 128, c, .95)}<circle cx="130" cy="208" r="84" fill="#FEFFEF" stroke="${INK}" stroke-width="5"/><path d="M26 42Q46 170 30 330H12V42Z" fill="#fff" opacity=".2"/></g><use href="#pp${u}" fill="none" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="M11 44H249M11 330H249" stroke="${INK}" stroke-width="4"/>
<text x="130" y="88" text-anchor="middle" class="ct out" font-size="${fit(CONFIG.GAME_NAME, 196, 34)}">${esc(CONFIG.GAME_NAME)}</text><g transform="translate(58 134) scale(.72)">${kind === "tale" ? T("translate(100 102)", [[0, 0, 74, "#FFB515"], [62, -52, 26, "#FF6F91"], [-60, 54, 22, "#9C8BFF"]].map(([x, y, r, f]) => P(`M${x} ${y - r}Q${x + r * .16} ${y - r * .16} ${x + r} ${y}Q${x + r * .16} ${y + r * .16} ${x} ${y + r}Q${x - r * .16} ${y + r * .16} ${x - r} ${y}Q${x - r * .16} ${y - r * .16} ${x} ${y - r}Z`, f)).join("")) : kind === "hoop" ? T("translate(23 30) scale(.77)", CLOCK) : kind === "foilPack" ? T("translate(100 100) rotate(-9)", `<clipPath id="fp${u}"><rect x="-50" y="-70" width="100" height="140" rx="12"/></clipPath><g clip-path="url(#fp${u})">${RAINBOW.slice(0, 7).map((f, i) => `<path d="M${-150 + i * 34} 80L${-60 + i * 34} -80h34l-90 160Z" fill="${f}"/>`).join("")}</g><rect x="-50" y="-70" width="100" height="140" rx="12" fill="none" stroke="${INK}" stroke-width="7"/>`) + spark(62, 74, 24, "#fff") + spark(132, 124, 17, "#fff") + spark(150, 46, 13, "#FFE27A") : kind === "held" ? ball(100, 100, 78, "#FFB515", .36) : RARITY[kind] ? T("translate(100 100) scale(3.6)", Array.from({ length: RARITY[kind].pips }, (_, i, n = RARITY[kind].pips) => `<path d="M${(i - n / 2) * 13 + 1} -13h11v26l-5.500-6l-5.500 6Z" fill="${RARITY[kind].color}" stroke="${INK}" stroke-width="1.500" stroke-linejoin="round"/>`).join("")) : T("translate(13 6) scale(.87)", CREST)}</g>
<rect x="42" y="288" width="176" height="32" rx="16" fill="${c}" stroke="${INK}" stroke-width="4.5"/><text x="130" y="310" text-anchor="middle" class="ct" font-size="16" fill="${INK}">${label}</text></svg>`; };
/* ---------- The secret cards: one stained glass window a season, five cities in one picture. Drawn in the same 250 x 350 card space. ----------
   Every shape is cut into panes: pane() is one piece of glass, cutGlass() trims a set of panes to a shape and runs the lead around it. */
const LEAD = "#0E161D";
const pane = (d, c, w = 3) => `<path d="${d}" fill="${c}"/><path d="${d}" fill="url(#sheen)" stroke="${LEAD}" stroke-width="${w}" stroke-linejoin="round"/>`;
const cutGlass = (shape, panes, w = 3) => { const u = "gl" + ++uid; return `<clipPath id="${u}"><path d="${shape}"/></clipPath><g clip-path="url(#${u})">${panes.map(([d, c]) => pane(d, c, w)).join("")}</g><path d="${shape}" fill="none" stroke="${LEAD}" stroke-width="${w * 1.5}" stroke-linejoin="round"/>`; };
const came = (d, c, w, lead = 6) => L(d, LEAD, w + lead) + L(d, c, w); // a narrow piece of glass with lead on both sides
const setGlass = (x, y, k, s, a = 0) => T(`translate(${x} ${y}) rotate(${a} ${100 * k} ${100 * k}) scale(${k})`, s);

/* The light: panes fanning out from the ball, gold at the middle and deep blue at the edge, with green ground below. */
function fanGlass(seed, cx, cy, y1, ground) {
  const r = seeded(seed), N = 16, R = [0, 38, 62, 86, 112, 146, 300], sky = [["#FFF3B0", "#FFE88A"], ["#FFD45C", "#FFC23D"], ["#FF9D4D", "#FF7F5C", "#FFB04A"], ["#F0568C", "#D9479B", "#F2708F"], ["#8E4FD6", "#6E49D9", "#A653CC"], ["#3567DE", "#2A50C4", "#3E86E8"]], land = ["#1FA37A", "#168A7C", "#35B76B", "#127567", "#5CC46A"];
  const pt = R.map((q, i) => Array.from({ length: N }, (_, j) => { const a = (j + (i % 2) * .5 + (r() - .5) * .36) / N * 6.2832, m = q * (1 + (r() - .5) * .12); return [cx + m * Math.cos(a), cy + m * Math.sin(a)]; })), p = ([x, y]) => x.toFixed(1) + " " + y.toFixed(1);
  let s = "";
  for (let i = 0; i < 6; i++) for (let j = 0; j < N; j++) { const k = (j + 1) % N, q = i % 2 ? [pt[i][j], pt[i + 1][k], pt[i][k]] : [pt[i][j], pt[i + 1][j], pt[i][k]], t = i % 2 ? [pt[i][j], pt[i + 1][j], pt[i + 1][k]] : [pt[i][k], pt[i + 1][j], pt[i + 1][k]];
    for (const v of i ? [q, t] : [t]) { const y = (v[0][1] + v[1][1] + v[2][1]) / 3, set = y > ground ? land : sky[i]; if (v.every(z => z[1] > y1) || v.every(z => z[0] < 15) || v.every(z => z[0] > 235)) { r(); continue; } s += pane(`M${v.map(p).join("L")}Z`, set[Math.floor(r() * set.length)], 2.2); } }
  return s;
}
/* The border of small panes, and the dark plate the title sits on. */
const edgeGlass = (y1, cols) => { let s = ""; const w = 202 / 11, h = (y1 - 33) / 12, bit = (x, y, a, b, n) => pane(`M${x.toFixed(1)} ${y.toFixed(1)}h${a.toFixed(1)}v${b.toFixed(1)}h-${a.toFixed(1)}Z`, cols[n % cols.length], 2.2);
  for (let i = 0; i < 11; i++) s += bit(24 + i * w, 15, w, 9, i + 1) + bit(24 + i * w, y1 - 9, w, 9, i + 1); for (let i = 0; i < 12; i++) s += bit(15, 24 + i * h, 9, h, i) + bit(226, 24 + i * h, 9, h, i);
  return s + [[15, 15], [226, 15], [15, y1 - 9], [226, y1 - 9]].map(([x, y]) => pane(`M${x} ${y}h9v9h-9Z`, "#FFE9A8", 2.2)).join(""); };
const titleGlass = (y, cols) => [0, 1, 2, 3].map(i => pane(`M${15 + i * 55} ${y}h55V336h-55Z`, cols[i % cols.length], 2.2)).join("");

const GLASS = {
  bos: () => { const g = ["#2FBF5B", "#7FE07A", "#23A24E", "#98E88A"]; return [45, 135, 225, 315].map((a, i) => T(`rotate(${a} 100 88)`, cutGlass("M100 88 Q62 66 66 34 Q72 12 100 26 Q128 12 134 34 Q138 66 100 88Z", [["M50 0H100V90H50Z", g[i % 2 * 2]], ["M100 0H150V90H100Z", g[i % 2 * 2 + 1]], ["M50 50L100 26L100 62Z", g[3]]], 5))).join("") + E(100, 88, 9, 9, "#FFE27A", 5); },
  bkn: () => cutGlass("M34 14H166V106H34Z", [["M34 14H78V60H34Z", "#DDF3FF"], ["M78 14H122V40H78Z", "#FFFFFF"], ["M122 14H166V60H122Z", "#CBEAFB"], ["M34 60H78V106H34Z", "#BFE3F8"], ["M78 40H122V106H78Z", "#F4FBFF"], ["M122 60H166V106H122Z", "#E4F5FF"]], 4) + L("M70 92V42H130V92", "#E8432E", 5)
    + [["back", "#BFE3F8", 7, 3], ["front", "#FFFFFF", 9, 4.500]].map(([part, c, lead, w]) => L(netPath(100, 114, .89, part), LEAD, lead) + L(netPath(100, 114, .89, part), c, w)).join("")
    + ball(100, 80, 29, "#FF9A2E", .8) + L("M52 112Q100 134 148 112", LEAD, 15) + L("M52 112Q100 134 148 112", "#FF5A36", 7),
  nyc: () => came("M100 56 Q98 34 108 20", "#8A5A2C", 6) + cutGlass("M104 46 Q112 16 158 16 Q150 54 104 46Z", [["M100 50L160 12H100Z", "#8EE06A"], ["M100 50L160 12V60H100Z", "#35B04A"]], 5)
    + cutGlass("M100 58 Q70 38 42 56 Q16 80 28 128 Q42 182 78 186 Q92 186 100 180 Q108 186 122 186 Q158 182 172 128 Q184 80 158 56 Q130 38 100 58Z", [["M0 30H64Q38 90 62 200H0Z", "#C4152F"], ["M64 30H100V122H48Q48 76 64 30Z", "#FF5A5F"], ["M48 122H100V200H62Q50 160 48 122Z", "#E62E40"], ["M100 30H138Q154 80 152 122H100Z", "#F0384A"], ["M100 122H152Q150 160 138 200H100Z", "#FF6B62"], ["M138 30H200V200H138Q166 110 138 30Z", "#A80F2C"], ["M36 92Q34 68 56 62Q54 84 50 104Z", "#FFC2B8"]], 5),
  phi: () => came("M100 168V180", "#8A5A2C", 6) + E(100, 184, 13, 11, "#F2A63B") + cutGlass("M28 16H172V42H28Z", [["M28 16H76V42H28Z", "#8A4B22"], ["M76 16H124V42H76Z", "#B0672E"], ["M124 16H172V42H124Z", "#7A3F1C"]], 5) + cutGlass("M84 40H116V58H84Z", [["M84 40H116V58H84Z", "#D9822B"]], 5)
    + cutGlass("M58 74 Q62 54 100 54 Q138 54 142 74 Q146 128 170 152 Q178 170 160 172 H40 Q22 170 30 152 Q54 128 58 74Z", [["M20 50H100V90L20 84Z", "#FFD27A"], ["M100 50H180V84L100 90Z", "#F2A63B"], ["M20 84L84 89L70 156L20 150Z", "#FFB84A"], ["M84 89H118L128 158H70Z", "#FFE09A"], ["M118 89L180 84V150L128 158Z", "#D9822B"], ["M20 150L74 156V180H20Z", "#E0882C"], ["M74 156H128V180H74Z", "#FFC765"], ["M128 158L180 150V180H128Z", "#B8651E"]], 5) + L("M110 172 L102 152 L113 138 L102 122 L111 104", LEAD, 8),
  tor: () => came("M84 130 L70 154 L82 176 H100", "#1E8E66", 13) + cutGlass("M4 78 Q30 112 66 98 Q96 84 118 96 L134 74 Q130 38 160 34 Q194 36 196 56 L194 62 L164 70 Q156 88 150 110 Q140 142 108 146 Q66 150 40 128 Q14 112 4 78Z", [["M0 60H34L30 140H0Z", "#1E9E6C"], ["M34 60H64L66 150H30Z", "#4CCB74"], ["M64 60H96L100 150H66Z", "#27AE6B"], ["M96 60H122L134 150H100Z", "#6BDB7C"], ["M118 96L134 74L164 88L154 150H134Z", "#2FB970"], ["M120 20H162V72L158 92L134 78Z", "#7BE388"], ["M162 20H200V64L162 72Z", "#3CC274"]], 5)
    + cutGlass("M160 68 L192 73 Q190 86 176 88 Q160 86 153 79Z", [["M150 60H196V92H150Z", "#2FB970"]], 4) + cutGlass("M150 108 Q138 138 108 141 Q80 144 58 132 Q92 130 118 116 Q138 104 142 84 Q152 90 150 108Z", [["M50 80H110V150H50Z", "#FFF0A0"], ["M110 80H160V150H110Z", "#FFE27A"]], 4)
    + L("M162 69 L193 65", LEAD, 6) + L("M166 70L171 76L176 69L181 76L186 68", "#FFFFFF", 3) + E(156, 51, 8, 9, "#FFE04A", 4) + E(159, 51, 2.5, 5.5, LEAD, 0) + [[22, 97], [45, 104], [70, 99], [96, 92]].map(([x, y]) => P(`M${x - 11} ${y + 1}L${x + 1} ${y - 17}L${x + 11} ${y - 1}Z`, "#FF8A3C", 4)).join("")
    + came("M138 112 L160 120 L154 134", "#6BDB7C", 7) + came("M106 132 Q124 144 112 158 L122 176 H140", "#4CCB74", 13),
};

const WINDOW = {
  x1: () => `<rect width="250" height="350" fill="${LEAD}"/>` + fanGlass("atlantic", 125, 82, 272, 205) + glow(125, 82, 90, "gw", .55) + came("M200 128Q214 176 186 226", "#23A24E", 6) + setGlass(51, 22, .74, GLASS.bkn()) + setGlass(8, 46, .47, GLASS.phi(), 7) + setGlass(148, 66, .5, GLASS.bos(), 8)
    + setGlass(13, 164, .56, GLASS.nyc(), -5) + T("translate(234 146) scale(-.66 .66)", GLASS.tor()) + edgeGlass(272, ["#D41F3F", "#FFB515", "#1670C9"]) + titleGlass(272, ["#0C4F48", "#0F6152"]),
};
/* ---------- The Storybook cards: full-art matchups, one drawing each, edge to edge on the 250 x 350 card. Same ids as STORIES in config.js. ---------- */
const put = (id, x, y, k, rot = 0, look = {}) => `<g transform="translate(${x} ${y}) rotate(${rot} ${100 * k} ${100 * k}) scale(${k})">${DRAW[id]({ ...castById[id], ...look })}</g>`;
const down = (id, ...c) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">` + c.map((x, i) => `<stop offset="${(i / (c.length - 1)).toFixed(2)}" stop-color="${x}"/>`).join("") + "</linearGradient>";
const glowOf = (id, c) => `<radialGradient id="${id}"><stop offset="0" stop-color="${c}"/><stop offset=".45" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
const SCENE_DEFS = down("sc7", "#2F9BE0", "#6FC6F2", "#C4ECF7", "#FFF3CF") + down("sc6", "#35205E", "#8E3566", "#E8683F", "#FFC566") + down("sc1", "#1B1452", "#5B2A8C", "#D9487D", "#FF9E5E") + down("sc2", "#FF5E8A", "#FF9A56", "#FFD66B") + down("sc3", "#7A3B1E", "#B5652F", "#E09A4E") + down("sc4", "#0B1E4A", "#1D4C86", "#4FA3C7", "#BDE8F2") + down("sc5", "#2A1B5E", "#7B3E9E", "#FF7F7A", "#FFD27A")
  + glowOf("gw", "#FFFFFF") + `<linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#0A1030" stop-opacity=".28"/></linearGradient>` + glowOf("gy", "#FFE27A") + glowOf("gp", "#FF8FC7") + glowOf("gb", "#8FE3FF") + glowOf("gt", "#2FB98C") + grad("wood", ["#C67B38", "#EFB876", "#D08A45", "#F2C387", "#B86E30"], 'x1="0" y1="0" x2="250" y2="60"') + grad("beam", ["#FFF6C9", "#FFF6C9"], ACROSS)
  + down("veil", "#0B1226", "#0B1226").replace('stop-color="#0B1226"/><stop', 'stop-color="#0B1226" stop-opacity="0"/><stop') + grad("title", ["#FFFFFF", "#FFF3B8", "#FFC93C", "#FFF8D6", "#FFB515"], 'x1="0" y1="0" x2="0" y2="1"');
const glow = (x, y, r, id = "gw", o = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})" opacity="${o}"/>`;
const scatter = (seed, n, f) => { const r = seeded(seed); return Array.from({ length: n }, (_, i) => f(r, i)).join(""); };
const confetti = (seed, n, cols, y0 = 0, y1 = 220) => scatter(seed, n, (r, i) => `<rect x="${(r() * 250).toFixed(0)}" y="${(y0 + r() * (y1 - y0)).toFixed(0)}" width="${(4 + r() * 4).toFixed(1)}" height="${(7 + r() * 5).toFixed(1)}" rx="1.500" fill="${cols[i % cols.length]}" transform="rotate(${(r() * 360).toFixed(0)} ${(r() * 250).toFixed(0)} 120)"/>`);
const firework = (x, y, r, c, n = 14) => `<g stroke="${c}" stroke-width="3.200" stroke-linecap="round">` + Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, p = q => (x + r * q * Math.cos(a)).toFixed(1) + " " + (y + r * q * Math.sin(a) + q * q * r * .1).toFixed(1); return `<path d="M${p(.34)}L${p(i % 2 ? .78 : 1)}"/>`; }).join("") + `</g>` + Array.from({ length: n }, (_, i) => { const a = (i + .5) / n * 6.2832; return `<circle cx="${(x + r * 1.05 * Math.cos(a)).toFixed(1)}" cy="${(y + r * 1.05 * Math.sin(a)).toFixed(1)}" r="2.400" fill="#fff"/>`; }).join("");
const blocks = (seed, base, lo, hi, col, lit) => { const r = seeded(seed); let x = -4, s = "", w = ""; while (x < 254) { const b = 16 + r() * 22, h = lo + r() * (hi - lo), y = base - h; s += `<path d="M${x.toFixed(0)} ${base}V${y.toFixed(0)}${r() < .3 ? `l${(b / 2).toFixed(0)} -14l${(b / 2).toFixed(0)} 14` : `h${b.toFixed(0)}`}V${base}Z"/>`; for (let q = y + 8; q < base - 6; q += 11) for (let p = x + 5; p < x + b - 6; p += 8) if (r() < .45) w += `<rect x="${p.toFixed(0)}" y="${q.toFixed(0)}" width="4" height="6"/>`; x += b + 1; } return `<g fill="${col}">${s}</g><g fill="${lit}">${w}</g>`; };
const floor = y => `<path d="M0 ${y}H250V350H0Z" fill="url(#wood)"/><path d="M0 ${y}H250" stroke="${INK}" stroke-width="4"/><path d="M125 ${y}V350M85 ${y}L48 350M45 ${y}L-34 350M165 ${y}L202 350M205 ${y}L284 350" stroke="#8E5222" stroke-width="2" opacity=".6"/><ellipse cx="125" cy="${y + 46}" rx="118" ry="30" fill="none" stroke="#fff" stroke-width="5" opacity=".9"/>`;
const tipoff = (x, y, r = 17) => glow(x, y, r * 2.6, "gy") + ball(x, y, r);
const pine = (x, y, k, lights = 1) => T(`translate(${x} ${y}) scale(${k})`, R(-6, -10, 12, 16, 1, "#6B3F22", 4) + P("M0 -112L-22 -76H-12L-32 -44H-18L-42 -8H42L18 -44H32L12 -76H22Z", "#2F8B63", 4.500) + `<path d="M0 -112L-22 -76Q-10 -82 -2 -76Q8 -84 22 -76ZM-32 -44Q-16 -54 -4 -46Q12 -56 32 -44L25 -55H-25Z" fill="#fff"/>` + (lights ? [[-14, -60, "#FFD23F"], [10, -66, "#F2503B"], [-22, -24, "#8FE3FF"], [2, -30, "#FFD23F"], [24, -20, "#FF9CC2"], [0, -90, "#FFD23F"]].map(([a, b, c]) => E(a, b, 4, 4, c, 2.500)).join("") + star(0, -114, 12, "#FFD23F", 3.500) : ""));

/* A plain two-handled cup, x and y at its middle. */
const CUP = (x, y, k) => glow(x, y, 62 * k, "gy") + T(`translate(${x} ${y}) scale(${k})`, L("M-22 -24Q-46 -26 -40 -4Q-36 10 -14 12M22 -24Q46 -26 40 -4Q36 10 14 12", INK, 13) + L("M-22 -24Q-46 -26 -40 -4Q-36 10 -14 12M22 -24Q46 -26 40 -4Q36 10 14 12", "#FFC93C", 6)
  + P("M-7 20H7V36H-7Z", "#E89A1C", 4) + P("M-26 -34H26Q27 14 0 24Q-27 14 -26 -34Z", "#FFC93C", 4) + R(-31, -40, 62, 10, 4, "#FFE27A", 4) + R(-22, 34, 44, 13, 3, "#7A4A2E", 4) + `<path d="M-17 -24Q-17 2 -7 12" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".75"/>` + star(5, -8, 10, "#fff", 2.5));
/* A plain gold ring with a basketball for its stone, x and y at the middle of the stone. */
const RING = (x, y, k) => glow(x, y + 12, 78 * k, "gy") + T(`translate(${x} ${y}) rotate(-8) scale(${k})`, E(0, 40, 31, 33, "none", 21) + `<ellipse cy="40" rx="31" ry="33" fill="none" stroke="#FFB515" stroke-width="12"/><path d="M-29 50A31 33 0 0 0 4 73" stroke="#FFF0B0" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M29 28A31 33 0 0 1 20 66" stroke="#D88A10" stroke-width="5" fill="none" stroke-linecap="round"/>`
  + P("M-34 4L-24 24H24L34 4L26 -2H-26Z", "#FFC93C", 4) + [-20, -7, 7, 20].map(a => `<circle cx="${a}" cy="14" r="4.500" fill="#DFF6FF" stroke="${INK}" stroke-width="2.500"/>`).join("") + Array.from({ length: 12 }, (_, i) => { const a = i / 12 * 6.2832; return `<circle cx="${(25 * Math.cos(a)).toFixed(1)}" cy="${(-12 + 25 * Math.sin(a)).toFixed(1)}" r="5" fill="#FFE27A" stroke="${INK}" stroke-width="2.500"/>`; }).join("") + ball(0, -12, 20)) + spark(x + 30 * k, y - 34 * k, 11 * k) + spark(x - 33 * k, y - 4 * k, 7 * k);
const SNOWCAP = (x, y, k) => T(`translate(${x} ${y}) scale(${k})`, P("M-58 4Q-60 -22 -34 -26Q-20 -30 -2 -18Q16 -30 34 -26Q60 -20 56 6Q48 14 42 4Q34 -4 28 8Q22 20 14 8Q8 -2 0 6Q-8 18 -16 8Q-22 -4 -30 6Q-38 18 -44 6Q-50 2 -58 4Z", "#fff", 4.5));
const palm = (x, y, k, f, h) => T(`translate(${x} ${y}) scale(${k * f} ${k})`, L(`M0 0Q-6 ${-h / 2} 14 ${-h}`, INK, 15) + L(`M0 0Q-6 ${-h / 2} 14 ${-h}`, "#A06A3C", 8) + T(`translate(0 ${96 - h})`, ["M14 -96Q-10 -122 -40 -104Q-16 -106 4 -90Z", "M14 -96Q-8 -98 -28 -70Q-8 -84 14 -86Z", "M14 -96Q40 -124 66 -102Q42 -106 22 -90Z", "M14 -96Q40 -98 54 -68Q36 -84 16 -86Z", "M14 -96Q4 -124 20 -140Q22 -118 24 -96Z"].map(d => P(d, "#2F9A62", 4)).join("")));
const LEAF = (x, y, k, a, c) => T(`translate(${x} ${y}) rotate(${a}) scale(${k})`, P("M0 -13L4 -6L11 -8L8 0L12 5L4 6L0 12L-4 6L-12 5L-8 0L-11 -8L-4 -6Z", c, 2.5) + L("M0 -5V17", INK, 2));
const oak = (x, y, k, c, d) => T(`translate(${x} ${y}) scale(${k})`, P("M-6 0L-4 -34H4L6 0Z", "#6B3F22", 4) + P("M-34 -42Q-44 -66 -22 -74Q-16 -98 6 -92Q32 -96 32 -72Q48 -58 34 -42Q16 -28 0 -34Q-20 -28 -34 -42Z", c, 4.5) + `<path d="M-34 -42Q-20 -28 0 -34Q16 -28 34 -42Q38 -46 39 -52Q16 -40 0 -46Q-20 -42 -37 -52Z" fill="${d}"/>`);
const pumpkin = (x, y, k) => T(`translate(${x} ${y}) scale(${k})`, P("M-3 -20Q-6 -32 4 -36L9 -31Q4 -28 5 -20Z", "#4E8B3A", 4) + E(-17, 0, 17, 20, "#E8762B", 4) + E(17, 0, 17, 20, "#E8762B", 4) + E(0, 0, 14, 22, "#FF9A3D", 4) + `<path d="M-25 -8Q-24 -14 -18 -15" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none" opacity=".6"/>`);

const SCENE = {
  s1a: () => `<rect width="250" height="350" fill="url(#sc1)"/>` + scatter("n1", 26, r => `<circle cx="${(r() * 250).toFixed(0)}" cy="${(r() * 110).toFixed(0)}" r="${(.8 + r() * 1.4).toFixed(1)}" fill="#fff"/>`)
    + blocks("ob", 262, 70, 150, "#4A2272", "#FFB36B") + blocks("of", 262, 30, 90, "#2B1650", "#FFE98F") + floor(262)
    + glow(74, 214, 100, "gp", .8) + glow(180, 160, 104, "gy", .8) + put("phi", 92, 84, .76, 10) + put("nyc", -14, 142, .86, -7) + RING(70, 76, .9) + confetti("c1", 26, ["#FFD23F", "#8FE3FF", "#FF9CC2", "#fff"], 40, 200),
  s1b: () => `<rect width="250" height="350" fill="url(#sc2)"/>` + glow(84, 120, 170, "gy", .6) + T("translate(250 0) scale(-1 1)", P("M-10 232L58 112L78 128L96 110L170 232Z", "#7B4BA8", 4) + `<path d="M58 112L78 128L96 110L120 150L104 142L94 156L78 144L62 158L52 142L38 148Z" fill="#fff"/>` + P("M120 236L190 156L270 236Z", "#9A5BB8", 4)) + blocks("mx", 246, 14, 44, "#C2417C", "#FFE98F")
    + `<path d="M0 238Q120 222 250 240V350H0Z" fill="#E56B4A"/><path d="M0 238Q120 222 250 240" stroke="${INK}" stroke-width="4" fill="none"/><path d="M-10 350L96 236H150L262 350Z" fill="#5A4A6A"/><path d="M123 350V322M123 306V288M123 276V262M123 254V246" stroke="#FFE27A" stroke-width="5"/>`
    + glow(82, 140, 96, "gw", .9) + put("den", -2, 66, .82, -5) + put("ind", 42, 112, .96, -4) + tipoff(206, 118)
    + `<path d="M-6 34Q125 70 256 30" stroke="${INK}" stroke-width="3" fill="none"/>` + [[4, 37, "#2BB7A3"], [44, 47, "#FF4F87"], [85, 52, "#FFC93C"], [127, 52, "#6C5CE7"], [168, 48, "#3DBB5E"], [208, 40, "#F2673A"]].map(([x, y, c], i) => T(`translate(${x} ${y}) rotate(${[7, 5, 1, -2, -6, -8][i]})`, P("M0 0H36V34L31 40L27 34L22.500 40L18 34L13.500 40L9 34L5 40L0 34Z", c, 3) + `<g fill="#fff" opacity=".92"><circle cx="18" cy="17" r="6"/><circle cx="18" cy="6" r="2.400"/><circle cx="18" cy="28" r="2.400"/><circle cx="7" cy="17" r="2.400"/><circle cx="29" cy="17" r="2.400"/></g><circle cx="18" cy="17" r="2.600" fill="${c}"/>`)).join("")
    + [[24, 300, 15], [226, 292, 17], [8, 268, 11], [242, 258, 11]].map(([x, y, r]) => T(`translate(${x} ${y})`, Array.from({ length: 9 }, (_, a) => T(`rotate(${a * 40})`, E(0, -r * .62, r * .34, r * .46, "#FF9A2E", 2.500))).join("") + E(0, 0, r * .5, r * .5, "#FFC93C", 2.500))).join(""),
  s1c: () => `<rect width="250" height="350" fill="url(#sc3)"/><path d="M0 24H250M0 48H250M0 72H250M0 96H250M0 120H250M0 144H250M0 168H250M0 192H250M0 216H250M0 240H250M20 0V24M80 0V24M140 0V24M200 0V24M50 24V48M110 24V48M170 24V48M230 24V48M20 48V72M230 72V96M20 96V120M230 120V144M20 144V168M230 168V192M20 192V216M230 216V240" stroke="#5E2C14" stroke-width="2" opacity=".45"/>`
    + [[14, 52], [92, 66], [170, 52]].map(([x, w]) => P(`M${x} 196V${w === 66 ? 62 : 84}Q${x} ${w === 66 ? 22 : 48} ${x + w / 2} ${w === 66 ? 22 : 48}Q${x + w} ${w === 66 ? 22 : 48} ${x + w} ${w === 66 ? 62 : 84}V196Z`, "#FFF1B8", 5) + L(`M${x + w / 3} 196V${w === 66 ? 28 : 54}M${x + w * 2 / 3} 196V${w === 66 ? 28 : 54}M${x} 96H${x + w}M${x} 130H${x + w}M${x} 164H${x + w}`, "#8A5A34", 3)).join("")
    + scatter("cr", 44, (r, i) => { const x = (i % 15) * 18 + r() * 6 - 2, y = 214 + Math.floor(i / 15) * 14 + r() * 4; return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="9" fill="${["#5B2F4A", "#7A3E3A", "#46305E"][i % 3]}"/>`; }) + floor(258)
    + glow(76, 200, 104, "gy", .85) + glow(186, 146, 96, "gw", .9) + CUP(122, 72, .92) + put("bos", 112, 92, .72, 10) + put("sat", -4, 140, .84, -5) + tipoff(52, 92) + confetti("c3", 34, ["#FFD23F", "#FFF6C9", "#F2A33A", "#fff"], 20, 220),
  s1d: () => `<rect width="250" height="350" fill="url(#sc4)"/><g fill="none" stroke-linecap="round" opacity=".5"><path d="M-20 92Q50 24 118 76T270 40" stroke="#7DF0B8" stroke-width="26"/><path d="M-20 116Q60 60 130 104T270 72" stroke="#A98BFF" stroke-width="18"/></g>` + scatter("n4", 30, r => `<circle cx="${(r() * 250).toFixed(0)}" cy="${(r() * 130).toFixed(0)}" r="${(.8 + r() * 1.3).toFixed(1)}" fill="#fff"/>`)
    + `<path d="M0 214Q60 178 128 206Q190 176 250 204V350H0Z" fill="#8CC6E3"/><path d="M0 214Q60 178 128 206Q190 176 250 204" fill="none" stroke="${INK}" stroke-width="4"/>` + pine(26, 226, .72) + pine(222, 236, .95) + pine(150, 216, .5, 0) + `<path d="M0 268Q80 226 160 258Q210 240 250 256V350H0Z" fill="#F4FBFF"/><path d="M0 268Q80 226 160 258Q210 240 250 256" fill="none" stroke="${INK}" stroke-width="4"/><path d="M20 292Q50 282 84 290M150 300Q190 290 226 300" stroke="#BFDDEB" stroke-width="5" fill="none" stroke-linecap="round"/>`
    + glow(178, 168, 92, "gb", .9) + glow(66, 200, 96, "gw", .8) + put("nyc", 102, 116, .78, 6) + SNOWCAP(180, 172, .78)
    + T("translate(34 138) rotate(-14)", L("M0 26V-10Q0 -26 14 -26Q27 -26 27 -12", INK, 15) + L("M0 26V-10Q0 -26 14 -26Q27 -26 27 -12", "#fff", 9) + `<path d="M0 26V-10Q0 -26 14 -26Q27 -26 27 -12" fill="none" stroke="#F2503B" stroke-width="9" stroke-dasharray="7 8"/>`) + T("translate(70 146) rotate(20)", P("M0 24L-15 4H-8L-19 -14H-10L0 -34L10 -14H19L8 4H15Z", "#2F8B63", 4) + `<circle cx="-4" cy="-4" r="3.500" fill="#FFD23F"/><circle cx="5" cy="8" r="3.500" fill="#F2503B"/>`) + put("sat", -8, 134, .8, -3)
    + L("M62 -4V72", INK, 3) + glow(62, 96, 44, "gy") + R(55, 70, 14, 10, 2, "#FFC93C", 3) + ball(62, 96, 17) + `<path d="M-6 26Q62 60 125 34T256 20" stroke="${INK}" stroke-width="3" fill="none"/>` + [[14, 36, "#F2503B"], [40, 44, "#FFD23F"], [84, 48, "#7DF0B8"], [112, 40, "#FF9CC2"], [142, 29, "#FFD23F"], [172, 24, "#8FE3FF"], [204, 24, "#F2503B"], [234, 24, "#7DF0B8"]].map(([x, y, c]) => glow(x, y + 7, 13, "gw", .7) + E(x, y + 7, 5, 7, c, 2.500)).join("")
    + scatter("sn", 40, r => `<circle cx="${(r() * 250).toFixed(0)}" cy="${(r() * 330).toFixed(0)}" r="${(1.6 + r() * 2.6).toFixed(1)}" fill="#fff" opacity=".95"/>`),
  s1g: () => `<rect width="250" height="350" fill="url(#sc7)"/>` + glow(150, 176, 110, "gw", .9) + `<circle cx="150" cy="176" r="38" fill="#FFF0B8" stroke="${INK}" stroke-width="4"/>` + [[40, 66, 46], [196, 120, 34], [120, 40, 26]].map(([x, y, w]) => `<path d="M${x - w} ${y}h${2 * w}M${x - w * .5} ${y + 9}h${w * 1.3}" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round" opacity=".75"/>`).join("")
    + P("M-10 212L30 168L58 190L92 158L128 196L168 164L206 194L232 172L262 212Z", "#7B5AA6", 4) + `<path d="M0 208H250V350H0Z" fill="#2E8FB0"/><path d="M0 208H250" stroke="${INK}" stroke-width="4"/>` + [[125, 222, 60], [125, 236, 40], [60, 230, 26], [206, 226, 30], [96, 252, 30], [196, 250, 24]].map(([x, y, w]) => `<path d="M${x - w / 2} ${y}h${w}" stroke="#FFD98A" stroke-width="5" stroke-linecap="round" opacity=".85"/>`).join("")
    + palm(224, 268, .9, -1, 206) + `<path d="M0 272Q70 250 140 268Q200 256 250 264V350H0Z" fill="#F2C572"/><path d="M0 272Q70 250 140 268Q200 256 250 264" fill="none" stroke="${INK}" stroke-width="4"/>`
    + glow(70, 196, 96, "gw", .7) + put("phi", 104, 92, .74, 8) + put("hwd", -4, 124, .74, -4)
    + `<path d="M52 100Q76 34 128 52" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 10" fill="none"/>` + glow(50, 84, 48, "gw", .8) + ball(50, 84, 23) + glow(138, 58, 28, "gw", .8) + ball(138, 58, 12),
  /* Not in a set yet: Thanksgiving Eve, kept for a later season. */
  s1f: () => `<rect width="250" height="350" fill="url(#sc6)"/>` + scatter("t6", 22, r => `<circle cx="${(r() * 250).toFixed(0)}" cy="${(r() * 90).toFixed(0)}" r="${(.8 + r() * 1.3).toFixed(1)}" fill="#fff"/>`) + glow(122, 92, 110, "gy", .9) + `<circle cx="122" cy="88" r="44" fill="#FFF1C4" stroke="${INK}" stroke-width="4"/><g fill="#F2D793"><circle cx="106" cy="76" r="8"/><circle cx="134" cy="104" r="6"/><circle cx="138" cy="72" r="4"/></g>`
    + `<path d="M0 196Q60 160 130 190Q190 158 250 186V350H0Z" fill="#B4532F"/><path d="M0 196Q60 160 130 190Q190 158 250 186" fill="none" stroke="${INK}" stroke-width="4"/>` + oak(28, 190, .8, "#F2503B", "#B93226") + oak(222, 186, .84, "#FFB02E", "#D9801A") + oak(140, 192, .5, "#F2803A", "#C2571F")
    + `<path d="M0 240Q90 208 170 234Q214 220 250 230V350H0Z" fill="#D98A35"/><path d="M0 240Q90 208 170 234Q214 220 250 230" fill="none" stroke="${INK}" stroke-width="4"/>` + L("M10 262Q70 240 130 256M150 262Q200 246 244 252", "#A9601F", 3)
    + glow(66, 190, 104, "gy", .5) + glow(184, 170, 90, "gw", .35) + put("phi", 98, 84, .76, 8) + put("mia", -2, 112, .78, -4) + tipoff(52, 76, 16) + pumpkin(214, 254, .84) + pumpkin(36, 264, .66) + pumpkin(178, 266, .54)
    + [[24, 40, .9, 20, "#F2503B"], [92, 34, .7, -30, "#FFB02E"], [176, 58, .8, 60, "#F2803A"], [226, 96, .8, -15, "#F2503B"], [18, 122, .7, 80, "#FFB02E"], [128, 150, .7, 10, "#F2503B"], [226, 206, .6, 130, "#FFC93C"], [104, 250, .7, -60, "#F2503B"]].map(a => LEAF(...a)).join(""),
  s1e: () => `<rect width="250" height="350" fill="url(#sc5)"/>` + scatter("p5", 30, r => `<circle cx="${(r() * 250).toFixed(0)}" cy="${(r() * 130).toFixed(0)}" r="${(.8 + r() * 1.3).toFixed(1)}" fill="#fff"/>`) + glow(125, 150, 150, "gy", .9)
    + blocks("pa", 262, 26, 74, "#5A2C6E", "#FFE98F")
    + P("M121 34H129L134 112L146 172L178 262H150Q146 218 125 218Q104 218 100 262H72L104 172L116 112Z", "#7A4A8F", 4.500) + L("M118 74L132 88M132 74L118 88M117 96L133 110M133 96L117 110M112 134L138 168M138 134L112 168M101 184L118 214M149 184L132 214M92 208L108 226M158 208L142 226", "#FFD98A", 2.500) + R(109, 108, 32, 8, 3, "#FFC93C", 3.500) + R(98, 170, 54, 10, 3, "#FFC93C", 3.500) + L("M125 34V14", INK, 4)
    + [[125, 12, 9], [112, 60, 5], [140, 98, 5], [100, 150, 6], [152, 160, 5], [84, 226, 6], [166, 222, 6]].map(([x, y, r]) => spark(x, y, r)).join("")
    + `<path d="M0 258H250V350H0Z" fill="#3B3F94"/><path d="M0 258H250" stroke="${INK}" stroke-width="4"/>` + [[125, 274, 74], [84, 290, 52], [172, 292, 46], [40, 276, 34], [214, 276, 32]].map(([x, y, w]) => `<path d="M${x - w / 2} ${y}h${w}" stroke="#FFD27A" stroke-width="5" stroke-linecap="round" opacity=".7"/>`).join("") + `<path d="M-4 306Q125 280 254 306V354H-4Z" fill="#C9B6DE" stroke="${INK}" stroke-width="4"/><path d="M20 316H66M92 308H150M176 314H232M44 330H110M136 328H206" stroke="#9A84B8" stroke-width="3" stroke-linecap="round"/>`
    + glow(72, 208, 96, "gw", .8) + glow(188, 180, 92, "gp", .8) + put("nol", 88, 122, .74, 3) + put("sat", -10, 142, .82, -5) + tipoff(60, 104) + confetti("c5", 24, ["#5B7BE8", "#fff", "#F2503B", "#FFD23F"], 20, 200),
};
function fullArt(scene, title, line, foot, label) { // line: one line of text, or two // the frame every Storybook card shares
  const u = "st" + ++uid;
  return `<svg class="cardsvg" viewBox="0 0 250 350" role="img" aria-label="${esc(label)}"><clipPath id="${u}"><rect x="15" y="15" width="220" height="320" rx="11"/></clipPath>
<rect x="3" y="3" width="244" height="344" rx="20" fill="url(#rb)" stroke="${INK}" stroke-width="6"/><g clip-path="url(#${u})">${WINDOW[scene] ? WINDOW[scene]() : SCENE[scene]() + `<rect y="226" width="250" height="124" fill="url(#veil)" opacity=".8"/>`}</g><rect x="15" y="15" width="220" height="320" rx="11" fill="none" stroke="${INK}" stroke-width="3.500"/><rect x="8" y="8" width="234" height="334" rx="16" fill="none" stroke="#fff" stroke-width="2" opacity=".75"/>${[[11, 11], [11, 339], [239, 339]].map(([x, y]) => spark(x, y, 9)).join("")}
<path d="M208 6h24v40l-12-10l-12 10Z" fill="url(#rb)" stroke="${INK}" stroke-width="3.500" stroke-linejoin="round"/>${star(220, 20, 8, "#fff", 2.5)}
${Array.isArray(line) ? `<text x="125" y="296" text-anchor="middle" class="ct out" style="fill:url(#title)" font-size="${fit(title, 190, 22)}">${esc(title)}</text>${line.map((l, i) => `<text x="125" y="${308.5 + i * 11}" text-anchor="middle" class="cb line" font-size="10.500">${esc(l)}</text>`).join("")}<text x="125" y="330" text-anchor="middle" class="cb line" font-size="9.500">${esc(foot)}</text>`
    : `<text x="125" y="299" text-anchor="middle" class="ct out" style="fill:url(#title)" font-size="${fit(title, 172, 28)}">${esc(title)}</text><text x="125" y="315" text-anchor="middle" class="cb line" font-size="12.500">${esc(line)}</text><text x="125" y="328" text-anchor="middle" class="cb line" font-size="10.500">${esc(foot)}</text>`}</svg>`;
}
/* Both numbers, like "121/120 · SB-1": the first is its place after this season's 120 cards, the second is its own number across all seasons. */
const numbers = (no, sb) => `${no}/${CARD_IDS.length} · SB-${sb}`;
function storySVG(id) { const s = storyById[id.split("-")[0]], pair = s.cities.join(" and "), no = numbers(cardNo(id), s.sb); return fullArt(s.id, s.title, pair, `${s.date}  ·  ${no}`, `${s.title}, ${pair}, ${s.date}, Storybook card ${no}`); }
function secretSVG(id) { const s = secretById[id.split("-")[0]], no = numbers(CARD_IDS.length + 6, s.sb); return fullArt(s.id, s.title, [s.cities.slice(0, 3).join(", ") + ",", s.cities.slice(3).join(" and ")], `Secret card  ·  ${no}`, `${s.title}, ${s.cities.join(", ")}, secret Storybook card ${no}`); }
/* ---------- The picture behind a shared link: a Shot Clock score or a Playbook card, 1200 x 600, the 2 to 1 shape X shows for a large preview.
   Drawn in the Worker as one SVG, then turned into a PNG by worker/share/resvg.wasm. No page code here. ---------- */
/* How wide each letter from space to ~ is, in thousandths of the font size, so a long name can be made to fit. Made by docs/make-share-fonts.py. */
const WIDE = {
  t: [225,332,522,814,664,975,776,261,450,450,558,553,293,553,293,418,726,453,614,609,618,611,662,539,659,662,293,293,362,553,362,599,786,738,705,656,731,610,586,674,727,359,410,709,544,880,734,756,707,746,716,654,651,726,727,1016,721,698,627,470,368,470,440,593,380,664,668,550,664,640,559,659,665,350,400,636,340,981,673,685,663,663,586,611,482,678,679,983,679,661,576,466,280,466,561],
  f: [241,242,378,730,450,794,702,189,364,364,477,506,224,411,217,498,572,383,577,572,549,501,526,533,547,526,225,218,560,452,560,481,839,709,619,643,667,610,619,715,662,232,536,595,565,814,683,725,597,792,611,546,648,688,727,953,691,638,590,330,500,330,496,783,410,563,563,505,565,537,405,552,554,242,236,504,301,803,563,559,552,551,423,458,411,560,564,746,523,559,540,361,206,361,555] };
const wideOf = (k, t) => [...t].reduce((s, c) => s + (WIDE[k][c.charCodeAt(0) - 32] || 700), 0) / 1000;
const shrink = (k, t, max, px) => +Math.min(px, max / wideOf(k, t)).toFixed(1);
const say1 = (x, y, px, font, fill, t, more = "") => `<text x="${x}" y="${y.toFixed(1)}" font-size="${px}" font-family="${{ t: "Tome Titan", f: "Tome Fredoka", m: "Tome Mono" }[font]}" font-weight="${font === "f" ? 600 : 400}" fill="${fill}" ${more}>${esc(t)}</text>`;
const LED = { 0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg" };
function leds(n, cx, y, h) { // the score in the lit-up bars of a real shot clock
  const s = [...String(n)], W = d => d === "1" ? 0 : h * .5, g = h * .34, all = s.reduce((a, d) => a + W(d), 0) + (s.length - 1) * g; let x = cx - all / 2;
  return s.map(d => { const r = x + W(d), m = y + h / 2, b = y + h, P = { a: [x, y, r, y], b: [r, y, r, m], c: [r, m, r, b], d: [x, b, r, b], e: [x, m, x, b], f: [x, y, x, m], g: [x, m, r, m] }; x = r + g; return [...LED[d]].map(k => `M${P[k][0]} ${P[k][1]}L${P[k][2]} ${P[k][3]}`).join(""); }).join("");
}
const LATTICE = `<path d="${Array.from({ length: 30 }, (_, i) => `M${i * 80 - 600} 0l600 600M${i * 80} 0l-600 600`).join("")}" stroke="#fff" stroke-opacity=".035" stroke-width="2" fill="none"/>`;
/* What both pictures share: the lettering styles the cards use, the "Play free" pill and the Tome logo. */
const poster = (defs, art, x, pad, color, logo) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="600" viewBox="0 0 1200 600"><style>.ct{font-family:"Tome Titan"}.cb{font-family:"Tome Fredoka";font-weight:500}.line{fill:#fff;stroke:${INK};stroke-width:3.5px;paint-order:stroke;stroke-linejoin:round;font-weight:600}.out{fill:#FEFFEF;stroke:${INK};stroke-width:7px;paint-order:stroke;stroke-linejoin:round}</style><defs>${defs}</defs>${art}
<rect x="${x + 2}" y="444" width="${(227.6 + pad * 2 + 4).toFixed(1)}" height="78" rx="39" fill="none" stroke="${color}" stroke-width="4"/>${say1(x + 4 + pad, 496.5, 42, "m", color, "Play free")}<image xlink:href="${logo}" href="${logo}" x="1038" y="442" width="118" height="118"/></svg>`;
const PLAYER = "Guest player"; // someone who isn't logged in has no leaderboard name
function scorePoster({ name, score, top, ot, mode, lev, day }, logo) { // Survival lights up the stage instead of the score
  const surv = mode === "survival", won = surv && lev > SURVIVAL.stages, lit = surv ? Math.min(lev, SURVIVAL.stages) : score;
  const nm = name || PLAYER, px = shrink("t", nm, 455, 64), lines = surv ? [MODES.survival, `${num3(score)} ball${score === 1 ? "" : "s"} caught`, day ? `Run of ${new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}` : "Practice run"] : [top > 1 ? `${num3(top)} catches in a row` : "", ot ? `${ot} overtime${ot > 1 ? "s" : ""}` : ""].filter(Boolean), digits = String(lit).length, h = surv ? 128 : digits > 4 ? 110 : 150;
  return poster(`<radialGradient id="pa" gradientUnits="userSpaceOnUse" cx="350" cy="220" r="760"><stop offset="0" stop-color="#6a1747"/><stop offset=".5" stop-color="#2a0b20"/><stop offset="1" stop-color="#08060a"/></radialGradient><linearGradient id="ph" gradientUnits="userSpaceOnUse" x1="0" y1="50" x2="0" y2="500"><stop offset="0" stop-color="#ffd9ec"/><stop offset=".5" stop-color="#ff5bab"/><stop offset="1" stop-color="#a5225f"/></linearGradient><filter id="pg" filterUnits="userSpaceOnUse" x="0" y="0" width="720" height="600"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
    `<rect width="1200" height="600" fill="url(#pa)"/>${LATTICE}<g fill="none" stroke="url(#ph)" stroke-linecap="round" stroke-linejoin="round" filter="url(#pg)"><rect x="66" y="52" width="568" height="306" rx="26" fill="#ff5bab" fill-opacity=".13" stroke-width="9"/><path d="M150 330L236 90M196 330L282 90" stroke-width="4" opacity=".28"/><path d="${leds(lit, 350, surv ? 130 : 98 + (150 - h) / 2, h)}" stroke="#fff0f7" stroke-width="${h / 6}"/>
<path d="${netPath(350, 384, 1.86, "all")}" stroke-width="4" opacity=".8"/><path d="M248 384A102 21 0 0 1 452 384" stroke-width="9" opacity=".7"/><circle cx="350" cy="334" r="52" fill="#2a0b1e" stroke="#ffd9ec" stroke-width="7"/><path d="M298 334H402M350 282V386M314 298Q340 334 314 370M386 298Q360 334 386 370" stroke="#ffd9ec" stroke-width="5"/><path d="M248 384A102 21 0 0 0 452 384" stroke-width="14"/></g>${spark(662, 70, 26, "#ffc3e0")}${spark(70, 440, 13, "#ff5bab")}
${surv ? say1(350, 108, 34, "m", "#ffc3e0", won ? "ALL CLEAR" : "STAGE", 'text-anchor="middle" letter-spacing="5"') : ""}${say1(700, 105, 46, "m", "#ff9dcc", "SHOT CLOCK", 'letter-spacing="2.76"')}${say1(698, 140 + .9075 * px, px, "t", "#fff", nm)}${lines.map((t, i) => say1(700, 276.8 + i * 57.2, 44, "f", "#ffe3f0", t)).join("")}`, 700, 30, "#ffc3e0", logo);
}
const num3 = n => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
/* Each rarity has its own light: dark and darker background, glow, lettering, and the color of its tag. */
const LIGHT = { base: ["#0f5a42", "#082a20", "#1fd59a", "#a5ffe0", "#EFC486"], uncommon: ["#0f5a42", "#082a20", "#1fd59a", "#a5ffe0", "#4FD6A0"], rare: ["#4b2f9c", "#1b1140", "#9C8BFF", "#D9CCFF", "#C5B6FF"], legendary: ["#7a5208", "#2c1c04", "#FFC93C", "#FFE9A8", "#FFC93C"],
  story: ["#6a2a86", "#220f38", "#FF7BC8", "#FFD0EC", "url(#pc)"], secret: ["#14508a", "#081f3c", "#5CC8FF", "#CDEBFF", "url(#pc)"] };
const titleOf = id => { const [c, r] = id.split("-"); return r === "secret" ? secretById[c].title : r === "story" ? storyById[c].title : castById[c].city; };
const tierOf = (id, foil) => { const r = rarityOf(id); return r === "secret" ? "Secret Storybook" : RARITY[r].label + (foil ? " foil" : ""); };
function cardPoster({ name, item, foil, words }, logo) { // words: what to say instead, for the plain picture in worker/public/share
  const [c0, c1, hi, lo, tag] = LIGHT[rarityOf(item)], big = ["legendary", "story", "secret"].includes(rarityOf(item)), who = words ? words[0] : `${name || "A reader"} ${rarityOf(item) === "secret" ? "earned" : "pulled"}`, fs = shrink("f", who, 590, 44), title = words ? words[1] : titleOf(item), px = shrink("t", title, 590, 92), tier = words ? words[2] : tierOf(item, foil);
  const beams = big ? `<g fill="${hi}" opacity=".16">${Array.from({ length: 14 }, (_, i) => { const a = i / 14 * 6.2832, b = a + .2, at = v => `${(278 + 1500 * Math.cos(v)).toFixed(1)} ${(300 + 1500 * Math.sin(v)).toFixed(1)}`; return `<path d="M278 300L${at(a)}L${at(b)}Z"/>`; }).join("")}</g>` : "";
  return poster(`${/<defs>([\s\S]*)<\/defs>/.exec(sharedDefs())[1]}<radialGradient id="pa" gradientUnits="userSpaceOnUse" cx="280" cy="280" r="780"><stop offset="0" stop-color="${c0}"/><stop offset=".5" stop-color="${c1}"/><stop offset="1" stop-color="#05070a"/></radialGradient><radialGradient id="pl"><stop offset="0" stop-color="${hi}" stop-opacity=".85"/><stop offset=".55" stop-color="${hi}" stop-opacity=".25"/><stop offset="1" stop-color="${hi}" stop-opacity="0"/></radialGradient><linearGradient id="pc"><stop offset="0" stop-color="#FF9CC2"/><stop offset=".25" stop-color="#FFE27A"/><stop offset=".5" stop-color="#8FF0C0"/><stop offset=".75" stop-color="#9CCBFF"/><stop offset="1" stop-color="#D3B8FF"/></linearGradient><filter id="ps" filterUnits="userSpaceOnUse" x="20" y="0" width="540" height="600"><feGaussianBlur stdDeviation="13"/></filter>`,
    `<rect width="1200" height="600" fill="url(#pa)"/>${LATTICE}${beams}<circle cx="278" cy="300" r="${big ? 400 : 330}" fill="url(#pl)" opacity="${big ? 1 : .7}"/>${(big ? [[46, 70, 22], [505, 76, 30], [520, 500, 20], [40, 500, 16]] : [[510, 90, 20]]).map(a => spark(...a, lo)).join("")}
<rect x="96" y="62" width="364" height="513" rx="30" fill="#000" opacity=".66" filter="url(#ps)" transform="rotate(-4 278 300.5)"/><g transform="rotate(-4 278 300.5)">${cardSVG(item, foil).replace('<svg class="cardsvg"', '<svg x="92" y="40" width="372" height="521"')}</g>
${say1(560, 105 - 4, 46, "m", lo, "PLAYBOOK", 'letter-spacing="2.76"')}${say1(560, 136 + .919 * fs, fs, "f", "#fff", who)}${say1(558, 200 + .9075 * px, px, "t", "#fff", title)}<rect x="560" y="322" width="${(wideOf("f", tier) * 40 + 48).toFixed(1)}" height="64" rx="14" fill="${tag}"/>${say1(584, 367.8, 40, "f", "#10181f", tier)}`, 560, 42, lo, logo);
}
const theirs = n => n + (/s$/i.test(n) ? "'" : "'s");
/* A whole binder: how full it is, then a little card for every pocket, rarity by rarity, lit up once it's filled. */
function binderPoster({ name, season, own, foils, tales, taleAll }, logo) {
  const has = own.map(o => [...o].filter(c => c === "1").length), all = has.reduce((a, b) => a + b, 0), pct = fullness(all), who = theirs(name || "A reader") + " binder", px = shrink("t", who, 640, 56), R0 = 178, turn = 2 * Math.PI * R0, num = String(pct), np = num.length > 2 ? 118 : 150, nw = wideOf("t", num) * np, sw = wideOf("t", "%") * np * .5, x0 = 262 - (nw + sw + 6) / 2;
  const row = (r, i) => { const y = 172 + i * 66, c = RARITY[r].color; return say1(520, y + 37, 32, "f", "#fff", RARITY[r].label) + [...own[i]].map((o, n) => `<rect x="${694 + n % 15 * 24.500}" y="${y + Math.floor(n / 15) * 28}" width="19" height="24" rx="4" fill="${o === "1" ? c : "#fff"}" ${o === "1" ? `stroke="#05140f" stroke-width="1.500"` : 'fill-opacity=".1"'}/>`).join("") + say1(1072, y + 37, 32, "f", c, `${has[i]}/${own[i].length}`); };
  return poster(`<radialGradient id="pa" gradientUnits="userSpaceOnUse" cx="262" cy="270" r="860"><stop offset="0" stop-color="#14694e"/><stop offset=".5" stop-color="#0a2f25"/><stop offset="1" stop-color="#05070a"/></radialGradient><linearGradient id="pr" gradientUnits="userSpaceOnUse" x1="90" y1="90" x2="430" y2="450"><stop offset="0" stop-color="#FFE27A"/><stop offset="1" stop-color="#FFB515"/></linearGradient>`,
    `<rect width="1200" height="600" fill="url(#pa)"/>${LATTICE}<circle cx="262" cy="270" r="${R0}" fill="#05140f" fill-opacity=".45" stroke="#fff" stroke-opacity=".14" stroke-width="34"/>${all ? `<circle cx="262" cy="270" r="${R0}" fill="none" stroke="url(#pr)" stroke-width="34" stroke-linecap="round" stroke-dasharray="${(turn * all / CARD_IDS.length).toFixed(1)} ${turn.toFixed(1)}" transform="rotate(-90 262 270)"/>` : ""}
${say1(+x0.toFixed(1), 270 + np * .36, np, "t", "#fff", num)}${say1(+(x0 + nw + 6).toFixed(1), 270 + np * .36, np * .5, "t", "#FFC93C", "%")}${say1(262, 530, 44, "f", "#fff", `${all} of ${CARD_IDS.length} cards`, 'text-anchor="middle"')}
${say1(520, 76, 38, "m", "#a5ffe0", `PLAYBOOK ${seasonInfo(season).name}`, 'letter-spacing="2"')}${say1(518, 92 + px * .9, px, "t", "#fff", who)}${RARITIES.map(row).join("")}${say1(822, 478, 28, "f", "#a5ffe0", `${foils}/${FOIL_IDS.length} foils`)}${say1(822, 516, 28, "f", "#a5ffe0", `${tales}/${taleAll} Storybook`)}`, 520, 22, "#a5ffe0", logo);
}
const posterSVG = (s, logo) => s.kind === "binder" ? binderPoster(s, logo) : s.kind === "card" ? cardPoster(s, logo) : scorePoster(s, logo);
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
