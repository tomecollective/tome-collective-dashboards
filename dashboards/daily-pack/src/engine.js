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
