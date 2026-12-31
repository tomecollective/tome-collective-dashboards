/* ---------- The page: saving, screens, pack opening, mini game ---------- */
{
document.body.insertAdjacentHTML("afterbegin", sharedDefs());
const $ = id => document.getElementById(id), KEY = "tome-town-v1", calm = matchMedia("(prefers-reduced-motion:reduce)");
const wait = ms => new Promise(r => setTimeout(r, calm.matches ? Math.min(ms, 60) : ms));
const list = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
let canSave = true, S; const useName = () => { CONFIG.GAME_NAME = CONFIG.NAME_IDEAS[(S.nameIdea || 0) % CONFIG.NAME_IDEAS.length]; };
try { S = JSON.parse(localStorage.getItem(KEY)); } catch { canSave = false; }
/* Accounts: the Play button on Tome adds ?sid=<subscription id>. It is remembered on this device and taken out of the address. */
let sid = "", skew = 0, link = ""; // link: "" this device only, "wait" loading, "on" saved to the account, "off" can't reach it
if (CONFIG.ACCOUNTS) {
  const u = new URL(location.href), raw = (u.searchParams.get("sid") || "").trim().toLowerCase(), full = raw && !raw.startsWith("sub_") ? "sub_" + raw : raw;
  if (/^sub_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(full)) { sid = full; try { localStorage.setItem("tome_sid", sid); } catch {} } else try { sid = localStorage.getItem("tome_sid") || ""; } catch {}
  if (u.searchParams.has("sid")) { u.searchParams.delete("sid"); history.replaceState(null, "", u.pathname + u.search + u.hash); }
  if (sid) link = "wait";
}
const nowMs = () => Date.now() + skew + (S?.offset || 0) * 864e5, today = () => dayKey(nowMs());
if (!S || S.v !== 1) S = freshState(dayKey(Date.now())); mend(S);
let sound = true; try { sound = localStorage.getItem("tome_pack_sound") !== "0"; } catch {} // a choice for each device
const save = () => { if (link) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { canSave = false; } };
const say = t => { $("say").textContent = t; };
let toastT; const toast = t => { $("toast").textContent = t; $("toast").style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => $("toast").style.opacity = 0, 2600); };

/* Sound: starts with the first tap, and the speaker button turns it off for good on that device */
let ac; const beep = (notes, type = "triangle", vol = .12) => { if (!sound) return; try { ac = ac || new AudioContext(); ac.resume(); notes.forEach(([f, at, len]) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len); }); } catch {} };
const TUNE = { base: [[330, 0, .12]], uncommon: [[392, 0, .12], [523, .09, .18]], rare: [[440, 0, .12], [554, .09, .12], [740, .18, .3]], legendary: [[392, 0, .15], [523, .12, .15], [659, .24, .15], [784, .36, .2], [1047, .5, .6]] };

const cityOf = id => id === "tome" ? SECRET.city : castById[id.split("-")[0]].city;
const cardHTML = (id, foil) => `<span class="cwrap${foil ? " foil" : id === "tome" ? "" : rarityOf(id) === "rare" ? " holo" : rarityOf(id) === "legendary" ? " lux" : ""}">${cardSVG(id)}</span>`;
const barHTML = (n, of) => `<div class="bar"><i style="width:${Math.min(100, n / of * 100)}%"></i></div>`;

/* ---------- The account's binder ---------- */
let asking = null;
async function ask(path, body = {}) { // one request at a time, in order
  while (asking) await asking.catch(() => {});
  asking = (async () => { let r; try { r = await fetch("/api/" + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Tome-Sub": sid }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }); } catch { return { error: "busy" }; }
    const b = await r.json().catch(() => ({ error: "busy" })); return r.ok ? b : { error: b.error || "busy" }; })();
  try { return await asking; } finally { asking = null; }
}
function take(b) { // the server's copy is the real one; catches still on their way are put back on top
  if (b.error === "who") { leave(); toast("Open the game from Tome again to get your binder."); return false; }
  if (b.error) { link = link === "wait" || link === "off" ? "off" : link; return false; }
  if (b.state) S = b.state; skew = b.now - Date.now(); link = "on"; useName(); if (b.board) board = b.board; if (b.nick) nick = b.nick;
  if (b.newSeason) toast(`Season ${seasonInfo(S.cur.season).no} has started. Your last binder is on the shelf.`);
  return true;
}
const guest = () => CONFIG.ACCOUNTS && !link; // not logged in: rounds only, no packs and no binder
async function load() { // on opening the page, on coming back to it, and at midnight
  let g = null; try { g = JSON.parse(localStorage.getItem(GUEST)); } catch {} await sendRound(); if (!sid) return;
  const b = await ask("me", g ? { guest: g } : {}), ok = take(b); if (ok && g) { try { localStorage.removeItem(GUEST); } catch {} if (b.moved) toast(`Your ${num(b.moved)} points are on the leaderboard.`); }
  if (!$("over").firstChild && !G.on) { draw(); weekNews(); }
}
const GUEST = "tome_guest_round"; // a guest's best round today, kept so it can count when they log in for the first time
const LOGIN = (h, p) => `<section class="panel login"><h2>${h}</h2><p class="note">${p}</p><div class="row"><a class="btn small" href="${CONFIG.LOGIN_URL}">Log in</a><a class="btn small plain" href="${CONFIG.JOIN_URL}">Subscribe free</a></div></section>`;
function leave() { sid = ""; link = ""; skew = 0; board = null; pend(null); try { localStorage.removeItem("tome_sid"); S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; } if (!S || S.v !== 1) S = freshState(dayKey(Date.now())); mend(S); S.sound = sound; useName(); sync(); save(); route(); loadBoard(); }
async function fromServer(path, body) { // opening a pack or an exchange: the server draws the cards
  document.body.classList.add("busy"); const rid = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12); let b = { error: "busy" };
  for (let i = 0; i < 3 && b.error === "busy"; i++) { if (i) await new Promise(r => setTimeout(r, 700 * i)); b = await ask(path, { ...body, rid }); } document.body.classList.remove("busy");
  if (!take(b)) { if (b.error !== "who") toast("Can't reach your binder. Try again in a moment."); draw(); return null; }
  if (!b.result) { draw(); toast("Already opened on another device."); } return b.result;
}

/* ---------- Packs screen ---------- */
const SLOT = { daily: "One free pack every day", subscriber: "An extra pack for paid subscribers", ...Object.fromEntries(GAMES.map(g => [g, "For playing " + CONFIG.GAME_NAMES[g] + " today"])), held: "From last week's leaderboard" };
const NAME = { ...Object.fromEntries(RARITIES.map(r => [r, RARITY[r].label + " pack"])), daily: "Daily pack", subscriber: "Subscriber pack", ...Object.fromEntries(GAMES.map(g => [g, CONFIG.GAME_NAMES[g] + " pack"])), held: "Bonus pack" };
function untilNext() { const m = Math.ceil(msToNextDay(nowMs()) / 6e4); return (m >= 60 ? Math.floor(m / 60) + "h " : "") + m % 60 + "m"; }
function drawTop() {
  const s = seasonInfo(S.cur.season); $("sno").textContent = s.no; $("sname").textContent = s.name;
  const n = liveStreak(S); $("streakpill").hidden = guest(); $("streakpill").textContent = n ? plural(n, "day") + " in a row" : "No streak yet";
  $("snd").setAttribute("aria-label", sound ? "Turn sound off" : "Turn sound on"); $("mute").setAttribute("aria-label", sound ? "Turn sound off" : "Turn sound on"); $("mute").innerHTML = $("snd").innerHTML = `<svg viewBox="0 0 24 24" width="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500Z" fill="currentColor"/>${sound ? '<path d="M15.500 9q2 3 0 6M18.500 6.500q4 5.500 0 11"/>' : '<path d="M16 9.500l5 5M21 9.500l-5 5"/>'}</svg>`;
  const ready = guest() ? 0 : packsReady(S).length, can = guest() ? 0 : canSwapAny();
  $("nav").innerHTML = [["packs", "Packs", ready, '<path d="M5 4l1.500 1.200L8 4l1.500 1.200L11 4l1 1 1-1 1.500 1.200L16 4l1.500 1.200L19 4v16H5Z"/><path d="M5 8h14"/><path d="M12 11l1 2.200 2.300.3-1.700 1.600.5 2.300-2.100-1.200-2.100 1.200.5-2.300-1.700-1.600 2.300-.3Z" fill="currentColor" stroke-width="1"/>'], ["binder", "Binder", 0, '<path d="M5 4h13a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5Z"/><path d="M8.500 4v16M12 8.500h4M12 12h4"/>'], ["play", "Play", guest() ? 0 : GAMES.filter(g => !S.today.rounds[g].done).length, '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500v17M6 6q4 6 0 12M18 6q-4 6 0 12"/>'], ["swap", "Swap", can, '<path d="M4 9h14l-3.500-4M20 15H6l3.500 4"/>']]
    .map(([k, t, n, d]) => `<button class="tab" type="button" data-go="${k}"${view === k ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round">${d}</svg>${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("");
}
function drawPacks() {
  const ready = guest() ? [] : packsReady(S), first = ready[0];
  $("gname").textContent = CONFIG.GAME_NAME; $("gname").style.setProperty("--n", Math.max(...CONFIG.GAME_NAME.split(" ").map(w => w.length), 5));
  $("bigpack").innerHTML = packSVG(first || "daily"); $("bigpack").style.opacity = first || guest() ? 1 : .55;
  $("bigpack").setAttribute("aria-label", first ? "Open your " + NAME[first].toLowerCase() : "No packs left today"); $("bigpack").disabled = !first;
  $("marks").closest(".panel").hidden = guest(); $("slots").innerHTML = guest() ? LOGIN("Log in to open packs", "Any Tome subscription works, free or paid. You get a pack a day and a binder that follows you to every phone and computer.") + GAMES.map(g => `<div class="pslot">${packSVG(g)}<div><b>${CONFIG.GAME_NAMES[g]}</b><span>Play as many rounds as you like</span></div><button class="btn small plain" type="button" data-game="${g}">Play</button></div>`).join("") : ["daily", "subscriber", "hoop", "book", "held"].filter(k => (k !== "subscriber" || CONFIG.SUBSCRIBER_EXTRA_PACK) && (k !== "held" || S.held)).map(k => {
    const done = S.today.opened[k], can = packReady(S, k);
    const note = done ? "Next one in " + untilNext() : GAMES.includes(k) && !can ? "Play a round, whatever you score" : k === "held" && S.held > 1 ? `${S.held} waiting for you` : SLOT[k];
    const btn = can ? `<button class="btn small" type="button" data-open="${k}">Open</button>` : done ? `<span class="pill" style="border-width:2.500px">Opened</span>` : GAMES.includes(k) ? `<button class="btn small plain" type="button" data-game="${k}">Play</button>` : `<span class="pill" style="border-width:2.500px">Locked</span>`;
    return `<div class="pslot${done ? " done" : ""}">${packSVG(k)}<div><b>${NAME[k]}</b><span>${note}</span></div>${btn}</div>`; }).join("");
  const K = CONFIG.STREAK, n = liveStreak(S), nf = K.foilRepeats && n >= K.foil ? K.foil * (Math.floor(n / K.foil) + 1) : K.foil, foilDone = !K.foilRepeats && n >= K.foil;
  $("marks").innerHTML = [[`${n >= K.foil && K.foilRepeats ? "Next foil" : "One card turns foil"}`, foilDone ? 1 : n - (nf - K.foil), foilDone ? 1 : K.foil, foilDone ? "Done" : `Day ${nf}`], ["Secret card", S.cur.secret ? 1 : n, S.cur.secret ? 1 : K.secret, S.cur.secret ? "In your binder" : `Day ${K.secret}`], ["Gold card backs", S.goldBack ? 1 : n, S.goldBack ? 1 : K.goldBack, S.goldBack ? "Yours to keep" : `Day ${K.goldBack}`]]
    .map(([t, a, b, e]) => `<li><b>${t}</b><em>${e}</em>${barHTML(Math.max(0, a), b)}</li>`).join("") + `<li><span class="note" style="grid-column:1/-1">${S.today.opened.daily ? "Today is counted. " : "Open your daily pack to count today. "}Your longest streak is ${plural(S.streak.best, "day")}.</span></li>`;
  $("rates").innerHTML = RARITIES.map(r => `<div class="rate"><span>${RARITY[r].label}</span><div class="bar"><i style="width:${CONFIG.RATES[r]}%;background:${RARITY[r].color}"></i></div><span>${CONFIG.RATES[r]}%</span></div>`).join("");
  $("ratenote").textContent = `Every card in every pack uses the same rates, and each of the ${CAST.length} cities is equally likely.`;
  const end = new Date(seasonEnd(S.cur.season) + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }), left = daysBetween(S.today.d, seasonEnd(S.cur.season)) + 1;
  $("howseason").textContent = `Season ${seasonInfo(S.cur.season).no} runs through ${end}, so there are ${plural(left, "day")} left including today. Then a new season starts with an empty binder, and this one stays on your shelf.`;
  const E = CONFIG.EXCHANGE; $("howswap").textContent = `Got doubles? Turn ${list(RARITIES.map(r => E[r] + " " + RARITY[r].label.toLowerCase()))} into a one-card pack of the same rarity. A new day starts at midnight Central.`;
  $("howsave").textContent = link ? "Your binder is saved to your Tome subscription, so it's the same on every phone and computer you log in on. " : CONFIG.ACCOUNTS ? "Log in with any Tome subscription, free or paid, and your binder is the same on every phone and computer." : canSave ? "Your binder is saved in this browser on this device. It won't follow you to another phone or computer yet." : "This browser is blocking saved data, so your binder will be lost when you close the page.";
  if (link) $("howsave").insertAdjacentHTML("beforeend", '<button class="textbtn" type="button" id="leave">Not you? Use this device only</button>');
  if ($("tools")) { $("tools").hidden = !CONFIG.SHOW_TEST_TOOLS; $("tnow").textContent = `The game thinks today is ${S.today.d}.`; document.querySelector("[data-t=sub]").textContent = "Subscriber pack: " + (S.subscriber ? "on" : "off"); document.querySelector("[data-t=reset]").textContent = "Reset everything"; document.querySelector("[data-t=name]").textContent = "Name: " + CONFIG.GAME_NAME; }
}

/* ---------- Binder ---------- */
let shelfAt = -1;
function drawBinder() {
  const B = shelfAt < 0 ? S.cur : S.shelf[shelfAt], info = seasonInfo(B.season), own = ownedCount(B), all = CARD_IDS.length;
  $("v-binder").innerHTML = `<div class="bhead"><h1>${shelfAt < 0 ? "Your binder" : "Season " + info.no + " binder"}</h1>${shelfAt < 0 ? "" : `<div><button class="btn small plain" type="button" data-shelf="-1">Back to this season</button></div>`}
    <div style="font-weight:600">${own === all ? `All ${all} cards. The binder is full!` : `${own} of ${all} cards`}, ${info.name}</div>${barHTML(own, all)}</div>${guest() ? LOGIN("Log in to start your binder", "Your cards are saved to your Tome subscription, free or paid.") : ""}
  <section class="book"><div class="sheets">${[CAST.slice(0, CAST.length / 2), CAST.slice(CAST.length / 2)].map(half => `<div class="pockets">${half.flatMap(({ id: c }) => RARITIES.map(r => { const id = c + "-" + r, h = B.cards[id];
    return h ? `<button class="pocket" type="button" data-card="${id}" aria-label="${esc(`${cityOf(id)}, ${RARITY[r].label}${h.f ? ", foil" : ""}, ${plural(h.n, "copy").replace("copys", "copies")}`)}">${cardHTML(id, h.f)}${h.n > 1 ? `<span class="x">x${h.n}</span>` : ""}</button>`
      : `<div class="pocket empty"><svg viewBox="0 0 200 200" aria-hidden="true">${DRAW[c]({ a: "#000000", b: "#000000", c: "#000000", d: "#000000" })}</svg><span>${esc(cityOf(id))}<br>${RARITY[r].label}</span></div>`; })).join("")}</div>`).join('<div class="rings" aria-hidden="true"></div>')}</div></section>
  <section class="panel" style="margin-bottom:24px"><div class="secretrow">${B.secret ? `<button class="pocket" type="button" data-card="tome">${cardHTML("tome")}</button>` : `<div class="pocket empty" style="background:var(--green)"><span class="chunk" style="font-size:44px">?</span></div>`}<div><h2>Secret card</h2><p class="note">${B.secret ? `Found by opening your daily pack ${CONFIG.STREAK.secret} days in a row.` : `Open your daily pack ${CONFIG.STREAK.secret} days in a row to find out what this is.`}</p></div></div></section>
  ${shelfAt < 0 ? `<h2 style="font-size:26px;margin:0 0 12px">Past seasons</h2><div class="old">${S.shelf.map((b, i) => { const q = seasonInfo(b.season); return `<button class="panel oldb" type="button" data-shelf="${i}"><span class="spine" style="--sc:${["#4C9BE8", "#FF9CC2", "#FFB515", "#E8622C"][q.mood]}"></span><span><b class="chunk" style="font-size:19px">Season ${q.no}</b><br>${q.name}, ${ownedCount(b)} of ${all} cards</span></button>`; }).join("") || `<p style="font-weight:600">When this season ends, your binder moves here.</p>`}</div>` : ""}`;
}
function showCard(id) {
  const B = shelfAt < 0 ? S.cur : S.shelf[shelfAt], h = id === "tome" ? { n: 1 } : B.cards[id];
  modal(`<div class="mcard big">${cardHTML(id, h.f)}<div class="panel"><h2>${esc(cityOf(id))}</h2><p>${id === "tome" ? "Secret card" : RARITY[rarityOf(id)].label}${h.f ? ", foil" : ""}. ${h.n > 1 ? `You have ${h.n}, so ${plural(h.n - 1, "spare")}.` : "You have one."}</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>Close</button></div></div></div>`);
  const w = document.querySelector(".mcard .cwrap"); if (!calm.matches) w.onpointermove = e => { const r = w.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; w.style.transform = `perspective(900px) rotateY(${(x - .5) * 22}deg) rotateX(${(.5 - y) * 18}deg)`; w.style.setProperty("--fx", x * 100 + "%"); w.style.setProperty("--fy", y * 100 + "%"); };
  w.onpointerleave = () => w.style.transform = "";
}

/* ---------- Overlays ---------- */
let lastFocus, escDo = null;
function openOver(cls, html) { $("toast").style.opacity = 0; lastFocus = document.activeElement; const id = lastFocus?.dataset?.card; $("over").innerHTML = `<div class="over ${cls}" role="dialog" aria-modal="true">${html}</div>`; document.body.style.overflow = "hidden"; document.querySelector("main").inert = $("nav").inert = true; lastFocus = id ? `[data-card="${id}"]` : null; return $("over").firstChild; }
function closeOver() { $("over").innerHTML = ""; document.body.style.overflow = ""; document.querySelector("main").inert = $("nav").inert = false; escDo = null; draw(); (lastFocus && document.querySelector(lastFocus))?.focus({ preventScroll: true }); }
function modal(html) { const o = openOver("modal", html); escDo = closeOver; o.onclick = e => { if (e.target === o || e.target.closest("[data-close]")) closeOver(); }; o.querySelector("button")?.focus({ preventScroll: true }); return o; }
addEventListener("keydown", e => { if (e.key === "Escape") escDo?.(); });

/* ---------- Opening a pack ---------- */
const BITS = { base: 0, uncommon: 14, rare: 26, legendary: 60 }, BITC = { uncommon: ["#4FD6A0", "#FEFFEF"], rare: ["#9C8BFF", "#FF9CC2", "#FEFFEF"], legendary: ["#FFB515", "#FFE27A", "#FEFFEF", "#F2503B", "#4FD6A0"] };
function burst(host, r) { if (calm.matches || !BITS[r]) return; for (let i = 0; i < BITS[r]; i++) { const b = document.createElement("span"), a = Math.random() * 6.28, d = 150 + Math.random() * (r === "legendary" ? 380 : 190); b.className = "bit"; b.style.background = BITC[r][i % BITC[r].length]; if (i % 3 === 0) b.style.borderRadius = "50%"; host.append(b);
  b.animate([{ transform: "translate(-50%,-50%) scale(.4)" }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(${Math.random() * 500}deg) scale(1)`, offset: .55, opacity: 1 }, { transform: `translate(${Math.cos(a) * d * 1.1}px,${Math.sin(a) * d + 190}px) rotate(700deg) scale(.7)`, opacity: 0 }], { duration: 900 + Math.random() * 800, easing: "cubic-bezier(.15,.8,.4,1)" }).onfinish = () => b.remove(); } }
let drawing = false;
async function getCards(path, body, local) { if (drawing || guest()) return null; drawing = true; try { if (link) return link === "on" ? await fromServer(path, body) : null; sync(); const res = local(); if (!res) draw(); save(); return res; } finally { drawing = false; } }
async function runPack(kind) { const res = await getCards("open", { kind }, () => openPack(S, kind)); if (res) showPack(res); }
async function runExchange(r, again) { const res = await getCards("swap", { rarity: r }, () => exchange(S, r)); if (res) showPack(res, again); }
function showPack(res, again) { // again: straight to the card, no wrapper to tear
  const kind = res.kind, one = res.single, need = one && CONFIG.EXCHANGE[kind];
  const back = cardBack(S.goldBack), o = openOver("", `<div class="dim"></div><div class="glow"></div><div class="stage"><h2 id="ohead">Tear it open</h2><div class="mid" id="omid"><button class="tear" type="button" id="tear" aria-label="Tear open the ${NAME[kind].toLowerCase()}"><span class="t2 packsvg">${packSVG(kind)}</span><span class="t1 packsvg">${packSVG(kind)}</span><span class="cut"></span></button></div>
    <div style="display:grid;gap:12px;justify-items:center"><div class="count" id="ocount"${one ? " hidden" : ""}>${res.cards.map(() => "<i></i>").join("")}</div><div class="row c"><button class="btn" type="button" id="onext">Tear it open</button><button class="btn plain small" type="button" id="oskip" hidden style="align-self:center">Show all</button></div></div></div>`);
  const next = $("onext"), head = $("ohead"), mid = $("omid"), tear = $("tear"); let i = -1, step = "tear", busy = false; next.focus({ preventScroll: true });
  let x0 = null, moved = 0; const cut = tear.querySelector(".cut"); // swipe across the top of the pack, or just tap it
  tear.onpointerdown = e => { x0 = e.clientX; moved = 0; try { tear.setPointerCapture(e.pointerId); } catch {} };
  tear.onpointermove = e => { if (x0 === null || step !== "tear") return; const w = tear.offsetWidth; moved = Math.abs(e.clientX - x0); cut.style.width = Math.min(100, moved / w * 140) + "%"; if (moved > w * .6) go(); };
  tear.onpointerup = tear.onpointercancel = () => { x0 = null; if (step === "tear") cut.style.width = 0; };
  tear.onclick = () => { if (step === "tear") go(); };
  next.onclick = () => go(); $("oskip").onclick = () => { if (busy) return; if (one) { closeOver(); canExchange(S, kind) ? runExchange(kind, true) : 0; } else summary(); };
  escDo = () => { if (one || step === "sum" || step === "reward") { if (!busy) finish(); } else if (!busy) summary(); };
  async function go() {
    if (busy) return; busy = true;
    if (step === "tear") { step = "flip"; cut.style.width = "100%"; beep([[180, 0, .1], [240, .06, .1], [320, .12, .12]], "sawtooth", .05); await wait(130); tear.classList.add("go"); next.style.visibility = "hidden"; await wait(720); next.style.visibility = ""; $("oskip").hidden = one; deal(); }
    else if (step === "flip") await flip(); else if (step === "next" && one) { busy = false; return finish(); } else if (step === "next") { const f = mid.querySelector(".flip"); f.classList.add("away"); o.dataset.shown = 0; o.dataset.r = ""; await wait(260); i + 1 < res.cards.length ? deal() : summary(); }
    else if (step === "sum") rewardOr(); else if (step === "reward") rewardOr();
    busy = false;
  }
  function deal() { i++; step = "flip"; o.dataset.shown = 0; o.dataset.r = ""; const c = res.cards[i]; head.textContent = i ? "Next one" : "What's inside?"; next.textContent = "Flip";
    mid.innerHTML = `<div class="deck big"><div class="under">${res.cards.slice(i + 1).map((_, k) => `<div style="position:absolute;inset:0;transform:translate(${(k + 1) * 8}px,${(k + 1) * -8}px);z-index:${-k}">${back}</div>`).reverse().join("")}</div><button class="flip" type="button" aria-label="Flip card ${i + 1}"><span class="in"><span class="bk">${back}</span><span class="f">${cardHTML(c.id, c.foil)}${c.isNew ? '<span class="new">New</span>' : ""}</span></span></button></div>`;
    mid.querySelector(".flip").onclick = () => go(); }
  async function flip() { const c = res.cards[i], r = rarityOf(c.id), f = mid.querySelector(".flip");
    if (r === "legendary" || r === "rare") { o.dataset.r = r; if (r === "legendary") head.textContent = "Wait a second"; f.classList.add("tease"); await wait(r === "legendary" ? 760 : 380); f.classList.remove("tease"); }
    f.classList.add("on"); beep(TUNE[r]); await wait(r === "legendary" ? 420 : 200); o.dataset.r = r; o.dataset.shown = 1; burst(mid, r); if (r === "legendary" && !calm.matches) { o.classList.add("shake"); setTimeout(() => o.classList.remove("shake"), 500); }
    head.textContent = one ? (c.isNew ? "New card!" : "Another spare") : (c.foil ? "Foil " : "") + { base: "Base", uncommon: "Uncommon!", rare: "Rare!", legendary: "Legendary!" }[r]; say(`${RARITY[r].label}. ${cityOf(c.id)}. ${c.isNew ? "New card" : "Spare"}.`);
    $("ocount").children[i].classList.add("on"); step = "next"; if (one) { $("oskip").hidden = !canExchange(S, kind); $("oskip").textContent = `Open another (${plural(need, "spare")})`; } next.textContent = one ? "Done" : i + 1 < res.cards.length ? "Next card" : "See all five"; await wait(150); }
  function summary() { step = "sum"; o.dataset.r = ""; o.dataset.shown = 0; $("oskip").hidden = true; $("ocount").hidden = true; const n = res.cards.filter(c => c.isNew).length; head.textContent = n ? plural(n, "new card") + "!" : "All spares this time";
    mid.innerHTML = `<div class="sum">${res.cards.map(c => `<div>${cardHTML(c.id, c.foil)}${c.isNew ? '<span class="new">New</span>' : ""}${c.foil ? '<span class="ftag">Foil</span>' : ""}</div>`).join("")}</div>`; next.textContent = res.rewards.length ? "One more thing" : "Add to binder"; next.focus({ preventScroll: true }); }
  if (again) { step = "flip"; deal(); }
  let ri = 0;
  function rewardOr() { const w = res.rewards[ri++]; if (!w) return finish(); step = "reward"; const more = ri < res.rewards.length;
    head.textContent = plural(w.n, "day") + " in a row"; o.dataset.r = w.type === "foil" ? "rare" : "legendary"; o.dataset.shown = 1; burst(mid, "legendary"); beep(TUNE.legendary);
    const [art, txt] = w.type === "foil" ? [cardHTML(w.id, 1), `${esc(cityOf(w.id))} just turned foil.`] : w.type === "secret" ? [cardHTML("tome"), "You found the secret card."] : [`<span class="cwrap">${cardBack(true)}</span>`, "Your cards have gold backs from now on."];
    mid.innerHTML = `<div class="reward big">${art}<p class="lead">${txt}</p></div>`; say(txt); next.textContent = more ? "Next" : "Add to binder"; }
  function finish() { const full = res.full; closeOver(); if (!one) scrollTo(0, 0); if (full) fullBinder(); else { const left = packsReady(S).length; toast(left ? plural(left, "pack") + " still to open" : `${ownedCount(S.cur)} of ${CARD_IDS.length} cards in your binder`); } }
}
function fullBinder() { modal(`<div class="mcard big">${cardHTML("tome")}<div class="panel"><h2>Your binder is full!</h2><p>All ${CARD_IDS.length} cards of ${seasonInfo(S.cur.season).name}. That's every city in every rarity.</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>Close</button></div></div></div>`); burst($("over").firstChild, "legendary"); beep(TUNE.legendary); }

/* ---------- Turning spares into packs ---------- */
const canSwapAny = () => RARITIES.filter(r => canExchange(S, r)).length;
function drawSwap() {
  if (guest()) return $("v-swap").innerHTML = `<h1>Spares for packs</h1>` + LOGIN("Log in to swap spares", "Doubles turn into one-card packs once you have a binder.");
  $("v-swap").innerHTML = `<h1>Spares for packs</h1><p class="lead" style="margin:8px 0 18px">Turn spares into a one-card pack of the same rarity. It could be a new card or another spare. You always keep one of each.</p><div class="cols">${RARITIES.map(r => { const n = sparesOf(S.cur, r), miss = missingOf(S.cur, r).length, C = CONFIG.EXCHANGE[r], show = Math.max(C, Math.min(20, Math.ceil(n / C) * C));
    return `<section class="panel sw" style="--rc:${RARITY[r].color}"><div class="swp">${packSVG(r)}</div><div class="swb"><div class="top2"><h2>${RARITY[r].label}</h2><span class="pill">${plural(n, "spare")}</span></div><div class="spares" aria-hidden="true">${Array.from({ length: show }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</div>
      <p class="note">${miss ? `${plural(C, "spare")} for a pack. ${plural(miss, "card")} still missing.` : `All ${CAST.length} collected.`}</p>
      <div><button class="btn small" type="button" data-swap="${r}"${canExchange(S, r) ? "" : " disabled"}>${miss ? "Open a pack" : "Complete"}</button></div></div></section>`; }).join("")}</div>`;
}

/* Round music: a little tune of our own in A minor, played faster as the round speeds up. Each letter group is a bar of eighth notes. */
const TUNEBOOK = "A4 C5 E5 C5 F5 E5 D5 C5|B4 D5 G5 D5 E5 - B4 -|A4 C5 E5 A5 G5 E5 F5 D5|E5 G#5 B5 G#5 E5 - - -|F4 A4 C5 A4 E5 D5 C5 A4|G4 B4 D5 B4 F5 D5 B4 G4|A4 C5 F5 E5 D5 C5 B4 G#4|A4 E5 C5 E5 A5 - A4 -".split("|").flatMap(x => x.split(" ")), BASS = "A2 E3|G2 D3|A2 E3|E2 B2|F2 C3|G2 D3|D3 E3|A2 E3".split("|").map(x => x.split(" "));
const hz = n => { const m = /^([A-G])(#?)(\d)$/.exec(n); return 440 * 2 ** ((({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[m[1]] + (m[2] ? 1 : 0) + (+m[3] + 1) * 12 - 69) / 12); };
const BPM = [124, 142, 162, 184, 212], M = { at: 0, n: 0 };
function note(f, t, len, type, vol) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + len * .6); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .01); }
function music(bpm) { // queues the notes due in the next tenth of a second
  if (!sound) { M.at = 0; return; } try { ac = ac || new AudioContext(); if (ac.state !== "running") { ac.resume(); return; } if (M.at < ac.currentTime) M.at = ac.currentTime + .04;
    while (M.at < ac.currentTime + .13) { const step = 30 / bpm, i = M.n % TUNEBOOK.length, p = TUNEBOOK[i]; if (p !== "-") note(hz(p), M.at, step * .92, "square", .028); if (i % 2 === 0) note(hz(BASS[i >> 3][i >> 1 & 1]), M.at, step * 1.5, "triangle", .085); else note(5200, M.at, .025, "square", .006); M.at += step; M.n++; } } catch {}
}

/* ---------- The two games. The rules are in round.js; this part draws them and reads the finger, mouse or keys. ---------- */
let W = 0, H = 0, game = "hoop";
const G = { on: false, R: null, M: null, want: .5, pops: [], keys: {}, raf: 0, turn: 0, shake: 0, paused: false, done: null, swish: [] };
const img = svg => { // drawn once to a small canvas, so each frame only copies pixels
  const i = new Image(), c = document.createElement("canvas"); c.width = c.height = 240; c.ready = false;
  i.onload = () => { c.getContext("2d").drawImage(i, 0, 0, 240, 240); c.ready = true; if (!G.on) paint(); }; i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); return c; };
const sprite = (inner, vb = "-24 -24 48 48") => img(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="${vb}">${inner}</svg>`);
const WHISTLE = `<path d="M-19-9H4A15 15 0 1 1-9 8L-10 1H-19Z" fill="#C9D6DB" ${S5.replace('"5"', '"4"')}/><circle cx="4" cy="6" r="6" fill="${INK}"/><path d="M-4-14V-19M4-15V-21M12-13L15-18" stroke="${INK}" stroke-width="3.500" stroke-linecap="round"/>`;
const BRICK = P("M-20-10H20V12H-20Z", "#D9603B", 4) + L("M-20 1H20M-6-10V1M8 1V12", INK, 3) + shine("M-16-7H-9V-3H-16Z"), ICE = P("M-15-12L4-18L17-9V10L-2 18L-16 9Z", "#A9E6FF", 4) + L("M-15-12L-2-4L17-9M-2-4V18", INK, 3) + shine("M-12-6L-5-2V6L-12 2Z");
const MARK = on => `<svg viewBox="0 0 26 40" width="22" aria-hidden="true"><path d="M3 3H23V36L13 27L3 36Z" fill="${on ? "#F2503B" : "none"}" stroke="${INK}" stroke-width="4" stroke-linejoin="round"${on ? "" : ' opacity=".35"'}/></svg>`;
const NET = "M50 84 L66 146M66 86 L78 152M84 88 L92 155M100 88V156M116 88 L108 155M134 86 L122 152M150 84 L134 146M52 88 L92 152M68 90 L110 154M90 90 L128 150M148 88 L108 152M132 90 L90 154M110 90 L72 150M58 112H142M64 134H136";
const SPR = { ball: sprite(ball(0, 0, 20)), gold: sprite(ball(0, 0, 20, "#FFD23F") + spark(-11, -12, 8) + spark(13, 10, 6)), whistle: sprite(WHISTLE), brick: sprite(BRICK), ice: sprite(ICE), book: sprite(book(SECRET), "2 30 196 172"),
  back: sprite(R(30, 4, 140, 80, 10, "#fff") + R(74, 32, 52, 40, 4, "none") + `<path d="M46 82A54 13 0 0 1 154 82" fill="none" stroke="${INK}" stroke-width="15"/><path d="M46 82A54 13 0 0 1 154 82" fill="none" stroke="#F2673A" stroke-width="7"/>`, "10 0 180 180"),
  rim: sprite(L(NET, INK, 9) + L(NET, "#fff", 4) + `<path d="M46 82A54 13 0 0 0 154 82" fill="none" stroke="${INK}" stroke-width="16" stroke-linecap="round"/><path d="M46 82A54 13 0 0 0 154 82" fill="none" stroke="#F2673A" stroke-width="7.500" stroke-linecap="round"/>`, "10 0 180 180") };
const RULES = {
  hoop: [`Move the hoop under the basketballs. Baskets are ${HOOP.basket} points. Gold balls cut across the court and are ${HOOP.gold}.`, `There are ${HOOP.quarters} quarters of ${HOOP.quarter} seconds. Each one is faster, and the last ${HOOP.rush} seconds are the fastest.`, `Every ${HOOP.every} points earns ${HOOP.more} seconds of overtime, played at top speed.`, `Dodge the rest. A whistle costs ${HOOP.cost.whistle} point, a brick costs ${HOOP.cost.brick}, and ice freezes your hoop for a second. Bricks start in the 2nd quarter and ice in the 3rd.`, "Everyone gets the same drops each day."],
  book: [`Catch basketballs in the open book. Every ${ROUND.perPage} catches turns the page, and each page is faster and trickier than the last.`, `You have ${ROUND.lives} bookmarks. A dropped ball or a caught whistle costs one, and the round ends when they're gone. Every third page gives one back.`, "Five catches in a row doubles your points, ten triples them, up to five times. Catching right in the middle of the book adds a little more.", "Everyone gets the same drops each day."] };
const KEYS = { hoop: [`+${HOOP.basket}`, `+${HOOP.gold}`, `-${HOOP.cost.whistle}`, `-${HOOP.cost.brick}`, "Freeze"], book: ["10 points", "30 points, and falls faster", "Foul: dodge it"] };
const cv = $("cv"), cx = cv.getContext("2d"); function sizeCourt() { const r = $("court").getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); W = $("court").clientWidth; H = $("court").clientHeight; if (!r.width) return; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); paint(); }
const courtRO = new ResizeObserver(sizeCourt); courtRO.observe($("court"));
const num = n => n.toLocaleString("en-US");
function hud() {
  const R = G.R && G.R.g === game ? G.R : newRound("", game), hoop = game === "hoop"; $("cscore").parentNode.dataset.g = game; $("cscore").textContent = num(R.score); $("clives").hidden = hoop; $("tally").hidden = !hoop;
  if (hoop) { const q = quarterOf4(R), left = Math.max(0, Math.ceil(((q > 4 ? R.end : q * HOOP.quarter * ROUND.tps) - R.t) / ROUND.tps)), from = R.mark - HOOP.every; $("cmult").textContent = q > 4 ? "OT" : "Q" + q; $("cmult").dataset.x = 1; $("cpage").textContent = ":" + String(left).padStart(2, "0"); $("cpage").dataset.low = G.on && paceNo(R) === 4 ? 1 : 0;
    $("tbar").style.width = (R.score - from) / HOOP.every * 100 + "%"; $("tnote").textContent = `${num(Math.max(0, R.mark - R.score))} to ${R.ot ? "more " : ""}overtime`; return; }
  $("cpage").dataset.low = 0; $("cpage").textContent = "Page " + R.page; $("cmult").textContent = "x" + timesOf(R); $("cmult").dataset.x = timesOf(R); if ($("clives").dataset.n !== String(R.lives)) { $("clives").innerHTML = Array.from({ length: ROUND.lives }, (_, i) => MARK(i < R.lives)).join(""); $("clives").dataset.n = R.lives; $("clives").setAttribute("aria-label", plural(R.lives, "bookmark") + " left"); } }
const recap = D => game === "hoop" ? `You made ${plural(D.caught, "basket")}, ${D.top} in a row at best${D.ot ? `, and earned ${plural(D.ot, "overtime")}` : ""}.` : `You reached page ${D.page} and caught ${plural(D.caught, "ball")}, ${D.top} in a row at best.`;
function drawPlay() {
  $("v-play").querySelector("h1").textContent = CONFIG.GAME_NAMES[game]; $("pick").innerHTML = GAMES.map(g => `<button type="button" data-game="${g}" aria-pressed="${g === game}">${CONFIG.GAME_NAMES[g]}${!guest() && !S.today.rounds[g].done ? '<i aria-label="not played today"></i>' : ""}</button>`).join("");
  $("ckey").innerHTML = [ball(0, 0, 20), ball(0, 0, 20, "#FFD23F"), WHISTLE, BRICK, ICE].slice(0, KEYS[game].length).map((s, i) => `<span><svg viewBox="-24 -24 48 48">${s}</svg>${KEYS[game][i]}</span>`).join(""); $("rules").innerHTML = RULES[game].map(t => `<li>${t}</li>`).join("");
  $("cintro").textContent = guest() ? "Play as many rounds as you like. Log in to add your high score to the leaderboard." : "One round of each game counts a day, and each one gives you a pack, whatever you score. Practice as much as you like."; drawBoard(); hud(); if (G.on) return;
  const D = G.done, best = S.stats.best[game], move = game === "hoop" ? "hoop" : "book", how = `Slide your finger or mouse to move the ${move}. Arrow keys work too.`; $("cmsg").hidden = false;
  if (guest()) { $("cmsg").innerHTML = `<h2>${D ? num(D.score) + " points" : "Ready to play?"}</h2><p>${D ? recap(D) + (best > D.score ? ` Your high score is ${num(best)}.` : " That's your high score.") : how}</p><div class="row c"><button class="btn" type="button" data-round="guest">${D ? "Play again" : "Play"}</button></div>${D ? `<a class="btn small plain" href="${CONFIG.LOGIN_URL}">Log in to add your high score to the leaderboard</a>` : ""}`; return sizeCourt(); }
  const T = S.today.rounds[game], head = D ? (D.warm ? "Practice: " : "") + `${num(D.score)} points` : T.done ? "Today's round is in" : "Ready for today's round?";
  const line = D ? recap(D) + (D.warm ? "" : D.score && D.score >= best ? " That's your best round yet." : "") : T.done ? (T.score ? `You scored ${num(T.score)} today. ` : "") + `The next round opens in ${untilNext()}.` : how + " Only this one counts today, so try a practice round first if you like.";
  $("cmsg").innerHTML = `<h2>${head}</h2><p>${line}</p><div class="row c">${packReady(S, game) ? `<button class="btn" type="button" data-open="${game}">Open your pack</button>` : !T.done ? `<button class="btn" type="button" data-round="day">Play today's round</button>` : ""}<button class="btn small plain" type="button" data-round="warm">${D && D.warm ? "Practice again" : "Practice round"}</button></div>`; sizeCourt();
}
let starting = false;
async function startPlay(kind) { const warm = kind !== "day";
  if (G.on || starting) return; starting = true; let seed = "warm " + Math.random();
  try {
    if (guest()) { try { seed = (await (await fetch("/api/guest", { method: "POST", signal: AbortSignal.timeout(4000) })).json()).seed || seed; } catch {} }
    if (!warm) {
      if (link) { const b = await ask("start", { game }); if (!take(b)) { if (b.error !== "who") toast("Can't reach the leaderboard. Try again in a moment."); return draw(); } if (!b.seed) return draw(); seed = b.seed; G.day = b.day; }
      else { sync(); if (!startRound(S, game)) { save(); return draw(); } save(); seed = "day " + game + S.today.d; G.day = S.today.d; }
    }
  } finally { starting = false; }
  Object.assign(G, { on: true, warm, seed, R: newRound(seed, game), swish: [], M: newMoves(), want: .5, pops: [], keys: {}, turn: 0, shake: 0, paused: false, done: null, left: 0, t: performance.now() }); M.n = 0; M.at = 0; $("cmsg").hidden = true; $("court").classList.add("play"); $("clives").dataset.n = ""; $("court").scrollIntoView({ block: "center", behavior: calm.matches ? "auto" : "smooth" }); hud(); G.raf = requestAnimationFrame(tick);
}
const shout = (a, b, tune) => { G.turn = .8; G.shout = [a, b]; beep(tune, "square", .06); say(a); };
function endPlay() { // the round is over, or the person left it
  if (!G.on) return; G.on = false; cancelAnimationFrame(G.raf); $("court").classList.remove("play"); const sum = roundSum(G.R); G.done = { ...sum, warm: G.warm };
  if (guest()) { let old = null; try { old = JSON.parse(localStorage.getItem(GUEST)); } catch {} if (sum.score && /^g\./.test(G.seed) && !(old && old.day === S.today.d && old.game === game && old.score >= sum.score)) try { localStorage.setItem(GUEST, JSON.stringify({ day: S.today.d, game, score: sum.score, seed: G.seed, moves: packMoves(G.M, G.R.t) })); } catch {} S.stats.best[game] = Math.max(S.stats.best[game], sum.score); save(); beep(TUNE.rare); }
  if (!G.warm) { if (link) { pend({ day: G.day, game, moves: packMoves(G.M, G.R.t) }); sendRound(); } endRound(S, game, sum); save(); beep(TUNE.rare); }
  say(`Round over. ${sum.score} points.`);
}
/* The finished round waits on the device until the server has it, so a lost connection doesn't lose the score. */
const PEND = "tome_round"; let waiting = null; const pend = r => { waiting = r; try { r ? localStorage.setItem(PEND, JSON.stringify({ ...r, sid })) : localStorage.removeItem(PEND); } catch {} };
async function sendRound() { if (!waiting) { try { const p = JSON.parse(localStorage.getItem(PEND)); if (p && p.sid === sid) waiting = p; } catch {} } if (!waiting || !sid) return; const b = await ask("finish", { day: waiting.day, game: waiting.game, moves: waiting.moves }); if (b.error === "busy" || b.error === "slow") { toast("Your score is saved here and will be sent when you're back online."); return; } pend(null); if (b.error === "round") return toast("That round didn't come through, so it wasn't counted."); if (take(b) && !G.on && !$("over").firstChild) draw(); }
function tick(t) {
  if (!G.on) return; const R = G.R; G.left = Math.min(.1, G.left + (t - G.t) / 1000); G.t = t; if (G.paused) G.left = 0; else music(R.g === "hoop" ? BPM[paceNo(R)] : Math.min(212, 118 + 11 * R.page));
  while (G.left >= 1 / ROUND.tps && !R.over) { G.left -= 1 / ROUND.tps; if (G.keys.ArrowLeft) G.want -= .0245; if (G.keys.ArrowRight) G.want += .0245; G.want = Math.max(.04, Math.min(.96, G.want)); stepRound(R, noteMove(G.M, R.t, G.want));
    for (const e of R.ev) { if (e.k === "page") { G.turn = 1; G.shout = [`Page ${R.page}`, e.back ? "One bookmark back" : `+${ROUND.pageBonus}`]; beep(TUNE.uncommon); say("Page " + R.page); } else if (e.k === "time") shout("Overtime earned!", `+${HOOP.more} seconds`, TUNE.legendary); else if (e.k === "quarter") shout(e.n > 4 ? "Overtime" : ["", "", "2nd quarter", "3rd quarter", "4th quarter"][e.n], e.n > 4 ? "Top speed" : "Faster!", [[784, 0, .1], [784, .13, .1], [1047, .26, .25]]); else if (e.k === "rush") shout("Final 10", "Top speed", [[988, 0, .08], [988, .1, .08], [988, .2, .16]]); else if (e.bad) { G.shake = 1; G.pops.push({ x: e.x, t: e.k === "ice" ? "Frozen" : e.k === "brick" ? `Brick ${e.pts || 0}` : `Foul ${e.pts || 0}`, l: .9, bad: true }); beep(e.k === "ice" ? [[1200, 0, .08], [900, .07, .15]] : [[150, 0, .2]], "square", .07); } else if (e.k === "miss" || e.k === "foul") { G.shake = 1; G.pops.push({ x: e.x, t: e.k === "foul" ? "Foul" : "Dropped", l: .9, bad: true }); beep([[150, 0, .2]], "square", .07); } else { if (R.g === "hoop") G.swish.push({ k: e.k, d: e.x - R.x, t: 0 }); G.pops.push({ x: e.x, t: "+" + e.pts, l: .8, clean: e.clean }); beep(e.k === "gold" ? TUNE.rare : [[440 + 40 * Math.min(10, R.streak), 0, .08]], "triangle", .07); } } }
  const dt = 1 / 60; G.pops = G.pops.filter(p => (p.l -= dt) > 0); G.swish = G.swish.filter(p => (p.t += dt * 3.4) < 1); G.turn = Math.max(0, G.turn - dt / 1.3); G.shake = Math.max(0, G.shake - dt * 3); hud(); paint();
  if (R.over) { endPlay(); setTimeout(() => { if (view === "play" && !G.on && !$("over").firstChild) draw(); }, calm.matches ? 0 : 650); } else G.raf = requestAnimationFrame(tick);
}

/* ---------- The weekly leaderboard ---------- */
let board = null, nick = "";
/* Made-up players, only for the private preview, so the board has something on it. */
function sampleBoard(w, g) { const r = seeded("board" + g + w.k), top = g === "hoop" ? [40, 190, 1] : [250, 2600, 5], A = ["Dusty", "Golden", "Midnight", "Hardcover", "Cosmic", "Velvet", "Thunder", "Marble", "Copper", "Swift"], B = ["Bookworm", "Chapter", "Novel", "Footnote", "Librarian", "Inkwell", "Quill", "Hooper", "Sixth Man", "Layup"], day = daysBetween(w.k, S.today.d), days = day < 0 || day > 6 ? 7 : day + 1;
  const all = Array.from({ length: 40 }, (_, i) => ({ name: `${A[i % 10]} ${B[Math.floor(r() * 10)]} ${1 + Math.floor(r() * 99)}`, total: Math.round(Math.min(days, 5) * (top[0] + top[1] * Math.pow(r(), 1.7)) / top[2]) * top[2] })), mine = weekTotal(w, g); if (mine) all.push({ name: "You", total: mine, me: true });
  all.sort((a, b) => b.total - a.total); all.forEach((p, i) => p.place = i && all[i - 1].total === p.total ? all[i - 1].place : i + 1); return { week: w.k, of: all.length, top: all.slice(0, CONFIG.BOARD.show), me: all.find(p => p.me) || null, sample: true }; }
function settleHere() { if (link || !S.due) return; if (CONFIG.ACCOUNTS) { S.due = null; return save(); } const at = {}; for (const g of GAMES) { const b = sampleBoard(S.due, g); at[g] = b.me && { place: b.me.place, of: b.of }; } settleWeek(S, at); save(); }
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
function drawBoard() {
  const b = CONFIG.ACCOUNTS ? board && board[game] : sampleBoard(S.week, game), end = addDays(S.week.k, 6), K = CONFIG.BOARD; let from = 1; const tiers = K.packs.map(p => { const t = `<li><b>${from === p.to ? nth(p.to) : `${nth(from)} to ${nth(p.to)}`}</b><span>${plural(p.n, "bonus pack")}</span></li>`; from = p.to + 1; return t; }).join("");
  const row = p => `<li class="${p.me ? "me" : ""}${p.place <= 3 ? " p" + p.place : ""}"><i>${p.place}</i><span>${esc(p.me && p.name !== "You" ? p.name + " (you)" : p.name)}</span><b>${num(p.total)}</b></li>`;
  $("board").innerHTML = `<div class="bdtop"><h2>${CONFIG.GAME_NAMES[game]} this week</h2><span class="pill">Ends ${new Date(end + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}</span></div><p class="note">Your best ${K.countDays} rounds from Monday to Sunday are added up. ${b?.sample ? "<b>These are sample players for the preview.</b>" : ""}</p>`
    + (CONFIG.ACCOUNTS && !link ? `<p style="margin-top:12px"><a class="btn small plain" href="${CONFIG.LOGIN_URL}">Log in to add your high score to the leaderboard</a></p>` : link ? `<p class="note">You're on the board as <b>${esc(nick)}</b>. <button class="textbtn" type="button" id="renick">Give me another name</button></p>` : "")
    + (b ? b.top.length ? `<ol class="ranks">${b.top.map(row).join("")}${b.me && !b.top.some(p => p.me) ? `<li class="gap" aria-hidden="true"></li>${row(b.me)}` : ""}</ol>` : `<p class="note"><b>Nobody has played yet this week.</b></p>` : `<p class="note">Getting the board.</p>`);
  $("tiers").innerHTML = tiers + `<li><b>Everyone who plays</b><span>1 pack a day</span></li>`;
}
async function loadBoard() { if (!CONFIG.ACCOUNTS) return; let b; if (link) b = await ask("board"); else try { b = await (await fetch("/api/board", { method: "POST" })).json(); } catch {} if (b && b.board) { board = b.board; if (view === "play" && !G.on) drawBoard(); } }
function weekNews() { const L = S.last; if (!L || L.seen || $("over").firstChild || G.on || (link && link !== "on")) return; L.seen = true; save(); if (link) ask("me", { saw: 1 }); if (!L.place) return;
  modal(`<div class="mcard"><div class="panel"><h2>You finished ${nth(L.place)}</h2><p>That's out of ${plural(L.of, "player")} last week, in ${CONFIG.GAME_NAMES[L.game] || "the games"}, with ${num(L.total)} points. ${L.packs ? `${plural(L.packs, "bonus pack")} ${L.packs > 1 ? "are" : "is"} waiting for you.` : `The top ${CONFIG.BOARD.show} get bonus packs, and a new board has started.`}</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>${L.packs ? "Nice" : "Close"}</button></div></div></div>`); if (L.packs) burst($("over").firstChild, "legendary"); }

const TOWN = (() => { const r = seeded("court"); return Array.from({ length: 16 }, () => [.35 + r() * .45, r() < .35, 40 + r() * 26]); })();
let scene = null;
function drawScene(cx, C) {
  const sky = cx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, C[0]); sky.addColorStop(1, C[1]); cx.fillStyle = sky; cx.fillRect(0, 0, W, H);
  cx.save(); cx.globalAlpha = .28; cx.fillStyle = "#fff"; for (let x = -H; x < W + H; x += 150) { cx.beginPath(); cx.moveTo(x, H); cx.lineTo(x + H * .7, 0); cx.lineTo(x + H * .7 + 70, 0); cx.lineTo(x + 70, H); cx.fill(); } cx.restore();
  let x = 0; cx.fillStyle = C[2]; for (let i = 0; x < W; i++) { const [h, pt, w] = TOWN[i % 16], y = H - 46 - h * H * .4; cx.beginPath(); cx.moveTo(x, H); cx.lineTo(x, y); pt && cx.lineTo(x + w / 2, y - 20); cx.lineTo(x + w, y); cx.lineTo(x + w, H); cx.fill(); x += w + 3; }
  cx.fillStyle = "#E0A35E"; cx.fillRect(0, H - 46, W, 46); cx.strokeStyle = "#B87838"; cx.lineWidth = 3; cx.beginPath(); for (let i = -4; i < W / 60 + 4; i++) { cx.moveTo(i * 60 + 16, H - 46); cx.lineTo(i * 60, H); } cx.moveTo(0, H - 24); cx.lineTo(W, H - 24); cx.stroke(); cx.strokeStyle = INK; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(0, H - 46); cx.lineTo(W, H - 46); cx.stroke();
}
const SKY = [["#6FCDEB", "#D9F4E6", "#4FAE9B"], ["#FFB36B", "#FFE9B8", "#D9775A"], ["#8C7BEA", "#FFC2D9", "#5B4BA8"], ["#1C2A5E", "#4A5FB0", "#101A3E"], ["#0D7959", "#9DE5C8", "#0A5540"]]; // each page has its own sky
function paint() {
  if (!W) return; const R = G.R && G.R.g === game ? G.R : (G.R = newRound("", game)), hoop = R.g === "hoop", sky = (hoop ? quarterOf4(R) - 1 : R.page - 1) % SKY.length;
  if (!scene || scene.w !== W || scene.h !== H || scene.s !== sky) { const c = document.createElement("canvas"), k = cv.width / W; c.width = cv.width; c.height = cv.height; const g = c.getContext("2d"); g.scale(k, k); drawScene(g, SKY[sky]); scene = { c, w: W, h: H, s: sky }; }
  cx.save(); if (G.shake && !calm.matches) cx.translate(Math.sin(G.shake * 30) * 7 * G.shake, 0); cx.drawImage(scene.c, 0, 0, W, H);
  const r = Math.max(22, Math.min(30, W * .062)) * 2.4, put = (im, x, y, w, h, a) => { if (!im.ready) return; cx.save(); cx.translate(x, y); cx.rotate(a || 0); cx.drawImage(im, -w / 2, -h / 2, w, h); cx.restore(); };
  const fall = (i, Y) => { const q = placeOf(i, R.t); put(SPR[i.k], q.x * W, Y(q.y), r, r, calm.matches ? 0 : i.k === "whistle" || i.k === "ice" ? swing(R.t / 30) * .35 : i.a * (R.t - i.t0) / 60); }; let line;
  if (hoop) { // the rim is as wide as the catch, the ball drops through it, and the net is drawn in front
    const w = W * HOOP.half * 2 / 108 * 180, x = R.x * W, y = H - w * .5 + w * .1; line = y - w * .5 + w * .455; const Y = v => v * line / ROUND.line, a = calm.matches ? 0 : Math.max(-.07, Math.min(.07, (G.want - R.x) * .4));
    put(SPR.back, x, y, w, w, a); for (const i of R.items) if (placeOf(i, R.t).u < 1.02) fall(i, Y); for (const s of G.swish) put(SPR[s.k], x + s.d * W * (1 - s.t) * .6, line + s.t * w * .5, r * (1 - s.t * .25), r * (1 - s.t * .25)); put(SPR.rim, x, y, w, w, a); if (R.cold) { cx.save(); cx.globalAlpha = .55; cx.fillStyle = "#BFEFFF"; cx.strokeStyle = "#fff"; cx.lineWidth = 4; cx.beginPath(); cx.roundRect(x - w * .4, y - w * .48, w * .8, w * .9, 14); cx.fill(); cx.stroke(); cx.restore(); } for (const i of R.items) if (placeOf(i, R.t).u >= 1.02) fall(i, Y);
  } else { const bw = Math.min(W * ROUND.half * 2.1, H * .42), bh = bw * .878; line = H - bh * .74 - 4; put(SPR.book, R.x * W, H - bh * .5 - 4, bw, bw, calm.matches ? 0 : Math.max(-.16, Math.min(.16, (G.want - R.x) * .8))); for (const i of R.items) fall(i, y => y * line / ROUND.line); }
  cx.textAlign = "center"; cx.lineJoin = "round"; const word = (t, x, y, size, fill) => { cx.font = `${size}px 'Titan One',sans-serif`; cx.lineWidth = size * .27; cx.strokeStyle = INK; cx.fillStyle = fill; cx.strokeText(t, x, y); cx.fillText(t, x, y); };
  for (const p of G.pops) word(p.t, Math.max(44, Math.min(W - 44, p.x * W)), line - 30 - (.8 - p.l) * 46, p.clean ? 31 : 25, p.bad ? "#FF8A7A" : p.clean ? "#FFFFFF" : "#FFE27A");
  if (G.turn) { const k = 1 - G.turn, a = calm.matches || hoop ? 0 : Math.max(0, 1 - k * 3); // a page sweeps across, then its number shows
    if (a) { const x = W * (1 - a) * 1.15 - W * .15; cx.fillStyle = "#FEFFEF"; cx.strokeStyle = INK; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(W + 9, -9); cx.lineTo(W - x, -9); cx.quadraticCurveTo(W - x - 46 * a, H / 2, W - x, H + 9); cx.lineTo(W + 9, H + 9); cx.fill(); cx.stroke(); }
    if (k < .85) { word(G.shout[0], W / 2, H * .36, Math.min(62, W * (hoop ? .1 : .15)), "#FEFFEF"); word(G.shout[1], W / 2, H * .36 + 40, 24, "#FFE27A"); } }
  cx.restore(); if (G.paused) { cx.fillStyle = "rgba(22,35,43,.6)"; cx.fillRect(0, 0, W, H); word("Paused", W / 2, H * .45, 44, "#FEFFEF"); word("Tap to carry on", W / 2, H * .45 + 38, 22, "#FFE27A"); }
}
const aim = e => { if (!G.on) return; const r = cv.getBoundingClientRect(); G.want = (e.clientX - r.left) / r.width; };
$("court").addEventListener("pointermove", aim); $("court").addEventListener("pointerdown", e => { if (G.on && G.paused) { G.paused = false; G.t = performance.now(); } aim(e); });
addEventListener("keydown", e => { if (G.on && /^Arrow(Left|Right)$/.test(e.key)) { G.keys[e.key] = 1; G.paused = false; e.preventDefault(); } }); addEventListener("keyup", e => { delete G.keys[e.key]; });
document.addEventListener("visibilitychange", () => { G.keys = {}; if (document.hidden) { if (G.on) { G.paused = true; paint(); } } else if (!G.on) { if (link) load(); else if (sync()) draw(); } });
addEventListener("pagehide", () => { if (G.on && !G.warm) { if (link) pend({ day: G.day, game, moves: packMoves(G.M, G.R.t) }); else { endRound(S, game, roundSum(G.R)); save(); } G.on = false; } });

/* ---------- Moving around ---------- */
const VIEWS = ["packs", "binder", "play", "swap"]; let view = "packs";
function draw() { document.body.dataset.link = link; if (link === "wait" || link === "off") { $("v-wait").hidden = false; $("nav").innerHTML = ""; for (const v of VIEWS) $("v-" + v).hidden = true; $("wtext").textContent = link === "wait" ? "Getting your binder" : "Can't reach your binder right now"; $("wagain").hidden = link === "wait"; return; } $("v-wait").hidden = true; drawTop(); document.body.dataset.view = view; for (const v of VIEWS) $("v-" + v).hidden = v !== view; ({ packs: drawPacks, binder: drawBinder, play: drawPlay, swap: drawSwap })[view](); }
function route() { const h = location.hash.slice(1); if (G.on) endPlay(); view = VIEWS.includes(h) ? h : "packs"; shelfAt = -1; G.done = null; draw(); if (view === "play") loadBoard(); }
function goTo(v) { if (location.hash.slice(1) === v || (v === "packs" && !location.hash)) { route(); } else location.hash = v; scrollTo(0, 0); }
function sync() { if (link) { if (link === "on" && today() !== S.today.d) load(); return false; } const r = rollTo(S, today()); if (r.changed) save(); settleHere(); if (r.newSeason) toast(`Season ${seasonInfo(S.cur.season).no} has started. Your last binder is on the shelf.`); return r.changed; }
addEventListener("hashchange", route);
document.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.go) goTo(d.go); else if (d.open) runPack(d.open); else if (b.id === "bigpack") { const k = packsReady(S)[0]; k && runPack(k); }
  else if (d.shelf) { shelfAt = +d.shelf; drawBinder(); scrollTo(0, 0); } else if (d.card) showCard(d.card); else if (d.swap) runExchange(d.swap); else if (d.round) startPlay(d.round); else if (d.game) { if (G.on) endPlay(); game = d.game; G.done = G.R = null; $("clives").dataset.n = ""; if (view === "play") draw(); else goTo("play"); }
  else if (b.id === "leave") leave(); else if (b.id === "renick") ask("nick").then(b => { if (b.nick) { nick = b.nick; board = b.board; drawBoard(); } }); else if (b.id === "wagain") { link = "wait"; draw(); load(); }
  else if (b.id === "snd" || b.id === "mute") { sound = !sound; S.sound = sound; save(); try { localStorage.setItem("tome_pack_sound", sound ? "1" : "0"); } catch {} drawTop(); beep(TUNE.uncommon); }
  /* TEST TOOLS START */
  else if (d.t) { if (d.t === "sub") S.subscriber = !S.subscriber; if (d.t === "day") { S.offset++; } if (d.t === "name") { S.nameIdea = ((S.nameIdea || 0) + 1) % CONFIG.NAME_IDEAS.length; useName(); save(); draw(); scrollTo({ top: 0 }); return toast("Name: " + CONFIG.GAME_NAME); }
    if (d.t === "week") { let got = 0; for (let i = 0; i < 7; i++) { for (const g of GAMES) if (startRound(S, g)) endRound(S, g, { score: g === "hoop" ? 40 + Math.floor(Math.random() * 120) : 400 + 10 * Math.floor(Math.random() * 200) }); for (const k of ["daily", "subscriber", "hoop", "book", "held", "held", "held"]) if (openPack(S, k)) got++; S.offset++; sync(); } save(); sync(); draw(); weekNews(); return toast(`Opened ${got} packs over 7 days`); }
    if (d.t === "season") S.offset += daysBetween(S.today.d, seasonEnd(S.cur.season)) + 1;
    if (d.t === "reset") { if (b.textContent !== "Tap again to erase") { b.textContent = "Tap again to erase"; return; } { const keep = S.nameIdea; S = freshState(dayKey(Date.now())); S.nameIdea = keep; } toast("Back to an empty binder"); }
    save(); sync(); draw(); weekNews(); if (d.t === "day") toast("It's now " + S.today.d); }
  /* TEST TOOLS END */
});
setInterval(() => { if ($("over").firstChild || G.on) return; if (sync()) draw(); else if (view === "packs") document.querySelectorAll(".pslot.done span:first-of-type").forEach(x => { if (/^Next/.test(x.textContent)) x.textContent = "Next one in " + untilNext(); }); }, 30000);
window.__R = () => G.R; // for the tests; the server replays every counted round, so this can't add points
$("logo").src = LOGO; useName(); sync(); save(); route(); if (link) load(); else { loadBoard(); weekNews(); }
}
