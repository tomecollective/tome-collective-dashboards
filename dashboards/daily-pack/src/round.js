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
