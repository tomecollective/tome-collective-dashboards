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
