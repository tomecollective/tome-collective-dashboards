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
