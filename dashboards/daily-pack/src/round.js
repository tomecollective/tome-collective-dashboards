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
