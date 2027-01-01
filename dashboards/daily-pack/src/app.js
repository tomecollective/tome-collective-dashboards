/* ---------- The page: saving, screens, pack opening, mini game ---------- */
{
document.body.insertAdjacentHTML("afterbegin", sharedDefs());
const $ = id => document.getElementById(id), KEY = "tome-town-v1", calm = matchMedia("(prefers-reduced-motion:reduce)");
const wait = ms => new Promise(r => setTimeout(r, calm.matches ? Math.min(ms, 60) : ms));
const list = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const plural = (n, w) => n + " " + w + (n === 1 ? "" : "s");
let canSave = true, S;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch { canSave = false; }
/* Accounts: the Play button on Tome adds ?sid=<subscription id>. It is remembered on this device and taken out of the address. */
let sid = "", skew = 0, link = ""; // link: "" this device only, "wait" loading, "on" saved to the account, "off" can't reach it
const FROM = "tome_from", HAD = "tome_had_binder"; // the friend's link someone came in on, until their binder is made. A device that has opened a binder before isn't someone new.
if (CONFIG.ACCOUNTS) {
  const u = new URL(location.href), raw = (u.searchParams.get("sid") || "").trim().toLowerCase(), full = raw && !raw.startsWith("sub_") ? "sub_" + raw : raw;
  if (/^sub_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(full)) { sid = full; try { localStorage.setItem("tome_sid", sid); } catch {} } else try { sid = localStorage.getItem("tome_sid") || ""; } catch {}
  const from = u.searchParams.get("from") || ""; try { if (sid && !localStorage.getItem(FROM)) localStorage.setItem(HAD, "1"); if (/^[0-9A-Za-z]{10}$/.test(from) && !localStorage.getItem(HAD)) localStorage.setItem(FROM, from); } catch {}
  if (u.searchParams.has("sid") || from) { u.searchParams.delete("sid"); u.searchParams.delete("from"); history.replaceState(null, "", u.pathname + u.search + u.hash); }
  if (sid) link = "wait";
}
const nowMs = () => Date.now() + skew + (S?.offset || 0) * 864e5, today = () => dayKey(nowMs());
if (!S || S.v !== 1) S = freshState(dayKey(Date.now())); mend(S);
let admin = !CONFIG.ACCOUNTS; // may gift packs. On the live site the server decides, and checks again on every gift.
let sound = true; try { sound = localStorage.getItem("tome_pack_sound") !== "0"; } catch {} // a choice for each device
const save = () => { if (link) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { canSave = false; } };
const say = t => { $("say").textContent = t; };
let toastT; const toast = t => { $("toast").textContent = t; $("toast").style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => $("toast").style.opacity = 0, 2600); };

/* Sound: starts with the first tap, and the speaker button turns it off for good on that device */
let ac; const beep = (notes, type = "triangle", vol = .12) => { if (!sound) return; try { ac = ac || new AudioContext(); ac.resume(); notes.forEach(([f, at, len]) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len); }); } catch {} };
const TUNE = { base: [[330, 0, .12]], uncommon: [[392, 0, .12], [523, .09, .18]], rare: [[440, 0, .12], [554, .09, .12], [740, .18, .3]], legendary: [[392, 0, .15], [523, .12, .15], [659, .24, .15], [784, .36, .2], [1047, .5, .6]], story: [[523, 0, .14], [659, .1, .14], [784, .2, .14], [1047, .3, .2], [1319, .44, .2], [1568, .58, .8]] };

const isSecret = id => rarityOf(id) === "secret";
const cityOf = id => isSecret(id) ? secretById[id.split("-")[0]].title : rarityOf(id) === "story" ? storyById[id.split("-")[0]].title : castById[id.split("-")[0]].city;
const AURA = id => isSecret(id) || rarityOf(id) === "story" ? `<span class="aura"></span>` : ""; // the glow behind an open Storybook card
const TWINKLE = [[22, 16, 0], [80, 34, .9], [14, 58, 1.7], [88, 66, .4], [52, 9, 2.1]].map(([x, y, d]) => `<i class="tw" style="left:${x}%;top:${y}%;animation-delay:${d}s"></i>`).join("");
const cardHTML = (id, foil) => `<span class="cwrap${foil ? " foil" : isSecret(id) ? " story" : { rare: " holo", legendary: " lux", story: " story" }[rarityOf(id)] || ""}">${cardSVG(id, foil)}${isSecret(id) || rarityOf(id) === "story" ? TWINKLE : ""}</span>`;
/* A foil sits on top, with the regular card tucked behind it once you have both. */
const stackHTML = (id, h) => h.f && plainOf(h) ? `<span class="stack"><span class="back">${cardHTML(id)}</span><span class="front">${cardHTML(id, 1)}</span></span>` : cardHTML(id, h.f);
const copies = (id, h) => !canFoil(id) ? (h.n > 1 ? h.n : "one") : h.f ? plural(h.f, "foil") + (plainOf(h) ? ` and ${plainOf(h)} regular` : ", no regular yet") : h.n > 1 ? `${h.n} regular` : "one regular";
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
  if (b.state) S = b.state; skew = b.now - Date.now(); link = "on"; if (b.board) board = b.board; if (b.nick) nick = b.nick; if (typeof b.admin === "boolean") admin = b.admin;
  if (b.newSeason) toast(`Season ${seasonInfo(S.cur.season).no} has started. Your last binder is on the shelf.`);
  return true;
}
const guest = () => CONFIG.ACCOUNTS && !link; // not logged in: rounds only, no packs and no binder
async function load() { // on opening the page, on coming back to it, and at midnight
  let g = null; try { g = JSON.parse(localStorage.getItem(GUEST)); } catch {} await sendRound(); if (!sid) return;
  let from = null; try { from = localStorage.getItem(FROM); } catch {} const b = await ask("me", { ...(g && { guest: g }), ...(from && { from }) }), ok = take(b); if (ok) try { localStorage.removeItem(FROM); localStorage.setItem(HAD, "1"); } catch {} if (ok && g) { try { localStorage.removeItem(GUEST); } catch {} if (b.moved) toast(`Your ${num(b.moved)} points are on the leaderboard.`); }
  if (!$("over").firstChild && !G.on) { draw(); weekNews(); }
}
const GUEST = "tome_guest_round"; // a guest's best round today, kept so it can count when they log in for the first time
const LOGIN = (h, p) => `<section class="panel login"><h2>${h}</h2><p class="note">${p}</p><div class="row"><a class="btn small" href="${CONFIG.LOGIN_URL}">Log in</a><a class="btn small plain" href="${CONFIG.JOIN_URL}">Subscribe free</a></div></section>`;
function leave() { admin = false; desk = null; sid = ""; link = ""; skew = 0; board = null; pend(null); try { localStorage.removeItem("tome_sid"); S = JSON.parse(localStorage.getItem(KEY)); } catch { S = null; } if (!S || S.v !== 1) S = freshState(dayKey(Date.now())); mend(S); S.sound = sound; sync(); save(); route(); loadBoard(); }
async function fromServer(path, body) { // opening a pack or an exchange: the server draws the cards
  document.body.classList.add("busy"); const rid = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12); let b = { error: "busy" };
  for (let i = 0; i < 3 && b.error === "busy"; i++) { if (i) await new Promise(r => setTimeout(r, 700 * i)); b = await ask(path, { ...body, rid }); } document.body.classList.remove("busy");
  if (!take(b)) { if (b.error !== "who") toast("Can't reach your binder. Try again in a moment."); draw(); return null; }
  if (!b.result) { draw(); toast("Already opened on another device."); } return b.result;
}

/* ---------- Packs screen ---------- */
const SLOT = { daily: "One free pack every day", subscriber: "One extra pack, a perk for paid members", hoop: "For playing " + CONFIG.GAME + " today", held: "Five extra cards", uncommonPack: "One uncommon card", rarePack: "One rare card", legendPack: "One legendary card", tale: "One special matchup card" };
const PACK_NAME = { ...Object.fromEntries(RARITIES.map(r => [r, RARITY[r].label + " pack"])), daily: "Daily pack", subscriber: "Premium pack", hoop: CONFIG.GAME + " pack", held: "Bonus pack", uncommonPack: "Uncommon pack", rarePack: "Rare pack", legendPack: "Legendary pack", tale: "Storybook pack" };
function untilNext() { const m = Math.ceil(msToNextDay(nowMs()) / 6e4); return (m >= 60 ? Math.floor(m / 60) + "h " : "") + m % 60 + "m"; }
function drawTop() {
  const s = seasonInfo(S.cur.season); $("sno").textContent = s.no; $("sname").textContent = s.name;
  const n = liveStreak(S); $("streakpill").hidden = guest(); $("streakpill").innerHTML = n ? plural(n, "day") + "<i> in a row</i>" : "No streak<i> yet</i>";
  $("snd").setAttribute("aria-label", sound ? "Turn sound off" : "Turn sound on"); $("mute").setAttribute("aria-label", sound ? "Turn sound off" : "Turn sound on"); $("mute").innerHTML = $("snd").innerHTML = `<svg viewBox="0 0 24 24" width="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500Z" fill="currentColor"/>${sound ? '<path d="M15.500 9q2 3 0 6M18.500 6.500q4 5.500 0 11"/>' : '<path d="M16 9.500l5 5M21 9.500l-5 5"/>'}</svg>`;
  const ready = guest() ? 0 : packsReady(S).length, can = guest() ? 0 : canSwapAny();
  $("nav").innerHTML = [["packs", "Packs", ready, '<path d="M5 4l1.500 1.200L8 4l1.500 1.200L11 4l1 1 1-1 1.500 1.200L16 4l1.500 1.200L19 4v16H5Z"/><path d="M5 8h14"/><path d="M12 11l1 2.200 2.300.3-1.700 1.600.5 2.300-2.100-1.200-2.100 1.200.5-2.300-1.700-1.600 2.300-.3Z" fill="currentColor" stroke-width="1"/>'], ["binder", "Binder", 0, '<path d="M5 4h13a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5Z"/><path d="M8.500 4v16M12 8.500h4M12 12h4"/>'], ["play", CONFIG.GAME, guest() ? 0 : S.today.round.n ? 0 : 1, '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500v17M6 6q4 6 0 12M18 6q-4 6 0 12"/>'], ["swap", "Swap", can, '<path d="M4 9h14l-3.500-4M20 15H6l3.500 4"/>']]
    .map(([k, t, n, d]) => `<button class="tab" type="button" data-go="${k}"${view === k ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round">${d}</svg>${t}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("");
}
function drawPacks() {
  const ready = guest() ? [] : packsReady(S), first = ready[0];
  $("gname").textContent = CONFIG.GAME_NAME; $("gname").style.setProperty("--n", Math.max(...CONFIG.GAME_NAME.split(" ").map(w => w.length), 5));
  $("bigpack").innerHTML = packSVG(first || "daily"); $("bigpack").style.opacity = first || guest() ? 1 : .55;
  $("bigpack").setAttribute("aria-label", first ? "Open your " + PACK_NAME[first].toLowerCase() : "No packs left today"); $("bigpack").disabled = !first;
  $("marks").closest(".panel").hidden = guest(); $("slots").innerHTML = guest() ? LOGIN("Log in to open packs", "Any Tome subscription works, free or paid. You get a pack a day and a binder that follows you to every phone and computer.") + `<div class="pslot">${packSVG("hoop")}<div><b>${CONFIG.GAME}</b><span>Play as many rounds as you like</span></div><button class="btn small plain" type="button" data-go="play">Play</button></div>` : PACKS.filter(k => (k !== "subscriber" || CONFIG.SUBSCRIBER_EXTRA_PACK) && (k !== "held" || S.held) && (k !== "tale" || S.tale) && (k !== "uncommonPack" || S.uncommonPack) && (k !== "rarePack" || S.rarePack) && (k !== "legendPack" || S.legendPack)).map(k => {
    const done = S.today.opened[k], can = packReady(S, k);
    const note = done ? "Next one in " + untilNext() : k === "hoop" && !can ? "Play a round, whatever you score" : ["held", "uncommonPack", "rarePack", "legendPack", "tale"].includes(k) && S[k] > 1 ? `${S[k]} waiting for you` : SLOT[k];
    const btn = can ? `<button class="btn small" type="button" data-open="${k}">Open</button>` : done ? `<span class="pill" style="border-width:2.500px">Opened</span>` : k === "hoop" ? `<button class="btn small plain" type="button" data-go="play">Play</button>` : `<span class="pill" style="border-width:2.500px">Locked</span>`;
    return `<div class="pslot${done ? " done" : ""}">${packSVG(k)}<div><b>${PACK_NAME[k]}</b><span>${note}</span></div>${btn}</div>`; }).join("");
  drawGift();
  const K = CONFIG.STREAK, at = trackDay(S), foilAt = (Math.floor(S.days / K.foil) + 1) * K.foil, box = d => { const k = K.packs[d], on = d <= at, now = d === at + 1, what = k ? PACK_NAME[k] : ""; // one day of the track: a card, or the pack that day brings
    return `<li class="${k ? "gets" : ""}${on ? " on" : now ? " now" : ""}" aria-label="Day ${d}${what ? ", " + what.toLowerCase() : ""}${on ? ", checked" : now ? ", next" : ""}"><b>${d}</b>${k ? packSVG(k) : ""}<i>${on ? '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.500l4 4L16 6"/></svg>' : ""}</i></li>`; };
  $("marks").innerHTML = `<li><b>New foil</b><em>Day ${foilAt} in all</em>${barHTML(S.days % K.foil, K.foil)}</li>`;
  $("track").innerHTML = Array.from({ length: K.days }, (_, i) => box(i + 1)).join("");
  $("tracknote").textContent = `${Object.entries(K.packs).map(([d, k], i) => `${i ? "day" : "Day"} ${d}${i ? "" : " brings"} ${/^[aeiou]/i.test(PACK_NAME[k]) ? "an" : "a"} ${PACK_NAME[k].toLowerCase()}`).join(", ").replace(/,([^,]*)$/, " and$1")}. ${S.today.opened.daily ? "Today is counted." : "Open your daily pack to check today's box."} A missed day goes back to day 1, and after day ${K.days} it starts again.`;
  $("tracksum").textContent = `You've played ${plural(S.days, "day")}, and your longest streak is ${plural(S.streak.best, "day")}.`;
  $("rates").innerHTML = Object.keys(CONFIG.RATES).map(r => `<div class="rate"><span>${RARITY[r].label}</span><div class="bar"><i style="width:${CONFIG.RATES[r]}%;background:${RARITY[r].color}"></i></div><span>${CONFIG.RATES[r]}%</span></div>`).join("");
  $("ratenote").textContent = `Every five-card pack uses these rates, and each of the ${CAST.length} cities is equally likely. About 1 in ${Math.round(100 / CONFIG.FOIL)} ${CONFIG.FOIL_IN.join(" and ")} cards comes out as a shiny foil. Rares, legendaries and Storybook cards come one way, with a shine of their own. Storybook cards are ${storiesOf(S.cur.season).length} special matchups that mark real games.`;
  const end = new Date(seasonEnd(S.cur.season) + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }), left = daysBetween(S.today.d, seasonEnd(S.cur.season)) + 1;
  $("howseason").textContent = `Season ${seasonInfo(S.cur.season).no} runs through ${end}, so there are ${plural(left, "day")} left including today. Then a new season starts with an empty binder, and this one stays on your shelf.`;
  const E = CONFIG.EXCHANGE; $("howswap").textContent = `Got doubles? Turn ${list(RARITIES.map(r => E[r] + " " + RARITY[r].label.toLowerCase()))} into a one-card pack of the same rarity, with a ${CONFIG.SWAP_UP}% chance of one rarity up. A new day starts at midnight Central.`;
  $("howsave").textContent = link ? "Your binder is saved to your Tome subscription, so it's the same on every phone and computer you log in on. " : CONFIG.ACCOUNTS ? "Log in with any Tome subscription, free or paid, and your binder is the same on every phone and computer." : canSave ? "Your binder is saved in this browser on this device. It won't follow you to another phone or computer yet." : "This browser is blocking saved data, so your binder will be lost when you close the page.";
  if (link) $("howsave").insertAdjacentHTML("beforeend", '<button class="textbtn" type="button" id="leave">Not you? Use this device only</button>');
  if ($("tools")) { $("tools").hidden = !CONFIG.SHOW_TEST_TOOLS; $("tnow").textContent = `The game thinks today is ${S.today.d}.`; document.querySelector("[data-t=sub]").textContent = "Premium pack: " + (S.subscriber ? "on" : "off"); document.querySelector("[data-t=reset]").textContent = "Reset everything"; }
}

/* ---------- Gifting packs: only an admin sees this ---------- */
let desk = null, sure = "", giftTo = 0;
const giftText = g => [g.packs && plural(g.packs, "bonus pack"), g.tales && plural(g.tales, "Storybook pack"), g.legends && plural(g.legends, "legendary pack"), g.rares && plural(g.rares, "rare pack")].filter(Boolean).join(" and ");
function drawGift() { const show = admin && (link === "on" || !CONFIG.ACCOUNTS); $("gift").hidden = !show; if (!show) return;
  if (!$("gpacks").options.length) for (const [k, id, d] of [["packs", "gpacks", 1], ["tales", "gtales", 0]]) $(id).innerHTML = Array.from({ length: GIFT[k] + 1 }, (_, i) => `<option${i === d ? " selected" : ""}>${i}</option>`).join("");
  $("gnote").textContent = "Only you can see this box. " + (link ? desk ? `${plural(desk.n, "reader")} ${desk.n === 1 ? "has" : "have"} a binder.` : "" : "In this preview every gift comes to you, so you can see how it looks to a reader.");
  if (link && !desk) { desk = { n: 0, players: [], gifts: [] }; ask("admin").then(b => { if (b.desk) { desk = b.desk; drawGift(); } else desk = null; }); }
  if (desk) { $("gnames").innerHTML = desk.players.map(p => `<option value="${esc(p)}">`).join(""); $("glog").innerHTML = desk.gifts.map(g => `<li><b>${esc(g.to)}</b><span>${giftText(g)}, ${g.day.slice(5).replace("-", "/")}</span></li>`).join(""); } }
const unsure = () => { sure = ""; $("gsend").textContent = "Send gift"; };
$("gform").addEventListener("input", () => { unsure(); $("gsaid").textContent = ""; $("gwhol").hidden = $("gto").value === "*"; });
$("gform").addEventListener("submit", async e => { e.preventDefault(); if (giftTo) return; const all = $("gto").value === "*", g = { to: all ? "*" : $("gwho").value.trim(), packs: +$("gpacks").value, tales: +$("gtales").value }, told = t => { $("gsaid").textContent = t; };
  if (!g.packs && !g.tales) return told("Choose at least one pack."); if (!g.to) return told("Type the player's leaderboard name first.");
  if (!sure) { sure = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12); $("gsend").textContent = `Yes, send ${giftText(g)}`; return told(`This goes to ${all ? "everyone with a binder" : g.to} and can't be taken back.`); }
  if (!link) { giveGift(S, g.packs, g.tales); save(); unsure(); told("Sent."); draw(); return giftNews(); }
  giftTo = 1; const b = await ask("admin", { gift: { ...g, rid: sure } }); giftTo = 0; if (b.desk) desk = b.desk;
  if (b.sent) { unsure(); told(`Sent ${giftText(b.sent)} to ${b.sent.to}. They'll see it the next time they open the game.`); drawGift(); load(); } else told(b.desk ? "Nobody with a binder has that name or ID." : "That may not have gone through. Press send again and it will only count once."); });
function giftNews() { const g = S.gave; if (!g || g.seen || $("over").firstChild || G.on || (link && link !== "on")) return; g.seen = true; save(); if (link) ask("me", { saw: "gift" });
  modal(`<div class="mcard"><div class="giftart">${g.packs ? packSVG("held") : ""}${g.tales ? packSVG("tale") : ""}</div><div class="panel"><h2>${g.friends ? "Your friend is in!" : "A gift from Tome"}</h2><p>${g.friends ? "Someone new opened their first pack from your link, so you both get a bonus pack. " : ""}${giftText(g)[0].toUpperCase() + giftText(g).slice(1)} ${g.packs + g.tales > 1 ? "are" : "is"} waiting for you.</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>Thanks</button></div></div></div>`); burst($("over").firstChild, "legendary"); }

/* ---------- Binder ---------- */
let shelfAt = -1;
/* The binder carries the reader's leaderboard name, on one line whatever its length. */
const myName = () => guest() ? "" : link ? nick : S.nick || "", whose = n => n ? `${esc(n)}${/s$/i.test(n) ? "'" : "'s"} binder` : "Your binder";
function fitTitle() { const h = document.querySelector("#v-binder h1"); if (!h || !h.clientWidth) return; h.style.fontSize = ""; for (let px = parseFloat(getComputedStyle(h).fontSize); h.scrollWidth > h.clientWidth && px > 9; px--) h.style.fontSize = px - 1 + "px"; }
addEventListener("resize", fitTitle); document.fonts?.ready.then(fitTitle);
function drawBinder() {
  const B = shelfAt < 0 ? S.cur : S.shelf[shelfAt], info = seasonInfo(B.season), own = ownedCount(B), all = CARD_IDS.length, tales = storiesOf(B.season), told = tales.filter(id => B.cards[id]).length;
  $("v-binder").innerHTML = `<div class="bhead"><h1>${shelfAt < 0 ? whose(myName()) : "Season " + info.no + " binder"}</h1>${shelfAt >= 0 ? `<div><button class="btn small plain" type="button" data-shelf="-1">Back to this season</button></div>` : guest() || (link && S.noName) ? "" : `<div><button class="textbtn" type="button" id="namehere">Change my name</button></div>`}
    <div style="font-weight:600">${own === all ? `All ${all} cards. Your ${info.name} binder is full!` : `${own} of ${all} cards, ${info.name}`}</div>${barHTML(own, all)}<div class="foilbar"><span>${foilCount(B)} of ${FOIL_IDS.length} foils</span>${barHTML(foilCount(B), FOIL_IDS.length)}</div></div>${guest() ? LOGIN("Log in to start your binder", "Your cards are saved to your Tome subscription, free or paid.") : ""}
  <section class="book"><div class="sheets">${[CAST.slice(0, CAST.length / 2), CAST.slice(CAST.length / 2)].map(half => `<div class="pockets">${half.flatMap(({ id: c }) => RARITIES.map(r => { const id = c + "-" + r, h = B.cards[id];
    return h ? `<button class="pocket" type="button" data-card="${id}" aria-label="${esc(`${cityOf(id)}, ${RARITY[r].label}. You have ${copies(id, h)}.`)}">${stackHTML(id, h)}${h.n > 1 ? `<span class="x">x${h.n}</span>` : ""}</button>`
      : `<div class="pocket empty"><svg viewBox="0 0 200 200" aria-hidden="true">${DRAW[c]({ a: "#000000", b: "#000000", c: "#000000", d: "#000000" })}</svg><span>${esc(cityOf(id))}<br>${RARITY[r].label}</span></div>`; })).join("")}</div>`).join('<div class="rings" aria-hidden="true"></div>')}</div></section>
  <section class="book tales"><div class="thead"><h2>Storybook cards</h2><span>${told + (B.secret ? 1 : 0)} of ${tales.length + 1}</span></div><p>Full-art matchups that mark real games. They turn up in about 1 card in ${Math.round(100 / CONFIG.RATES.story)}, and your binder is full without them.</p><div class="tpockets">${tales.map(id => { const h = B.cards[id], t = storyById[id.split("-")[0]];
    return h ? `<button class="pocket" type="button" data-card="${id}" aria-label="${esc(t.title)}, Storybook card">${cardHTML(id)}${h.n > 1 ? `<span class="x">x${h.n}</span>` : ""}</button>` : `<div class="pocket empty"><b class="chunk">?</b><span>${esc(t.title)}</span></div>`; }).join("")}${B.secret ? `<button class="pocket" type="button" data-card="${secretOf(B.season)}" aria-label="${esc(cityOf(secretOf(B.season)))}, secret Storybook card">${cardHTML(secretOf(B.season))}</button>` : `<div class="pocket empty"><b class="chunk">?</b><span>Secret card</span></div>`}</div></section>
  ${shelfAt < 0 ? `<h2 style="font-size:26px;margin:0 0 12px">Past seasons</h2><div class="old">${S.shelf.map((b, i) => { const q = seasonInfo(b.season); return `<button class="panel oldb" type="button" data-shelf="${i}"><span class="spine" style="--sc:${["#4C9BE8", "#FF9CC2", "#FFB515", "#E8622C"][q.mood]}"></span><span><b class="chunk" style="font-size:19px">Season ${q.no}</b><br>${q.name}, ${ownedCount(b)} of ${all} cards</span></button>`; }).join("") || `<p style="font-weight:600">When this season ends, your binder moves here.</p>`}</div>` : ""}
  <p class="foot">${B.secret ? "You filled this binder and earned the secret Storybook card." : `Fill all ${all} pockets to earn the secret sixth Storybook card.`}</p>`; fitTitle();
}
function showCard(id) {
  const B = shelfAt < 0 ? S.cur : S.shelf[shelfAt], h = isSecret(id) ? { n: 1 } : B.cards[id];
  modal(`<div class="mcard big"><div class="mhold">${AURA(id)}${stackHTML(id, h)}</div><div class="panel"><h2>${esc(cityOf(id))}</h2><p class="fact">${esc(factFor(id, B.season))}</p><p class="own">${rarityOf(id) === "story" ? (t => esc(`${t.cities.join(" and ")}, ${t.date}. `))(storyById[id.split("-")[0]]) : ""}${isSecret(id) ? `${esc(secretById[id.split("-")[0]].cities.join(", ").replace(/, ([^,]+)$/, " and $1"))}. Secret Storybook card` : RARITY[rarityOf(id)].label}. ${isSecret(id) ? "You earned it by filling the whole binder." : `You have ${copies(id, h)}${rarityOf(id) !== "story" && plainOf(h) > 1 ? `, so ${plural(plainOf(h) - 1, "spare")}` : ""}.`}</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>Close</button>${canShare() ? `<button class="btn small plain" type="button" data-share="${id}"${h.f ? ' data-foil="1"' : ""}>Share</button>` : ""}</div></div></div>`);
  const w = document.querySelector(".mcard .front .cwrap") || document.querySelector(".mcard .cwrap"); if (!calm.matches) w.onpointermove = e => { const r = w.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; w.style.transform = `perspective(900px) rotateY(${(x - .5) * 22}deg) rotateX(${(.5 - y) * 18}deg)`; w.style.setProperty("--fx", x * 100 + "%"); w.style.setProperty("--fy", y * 100 + "%"); };
  w.onpointerleave = () => w.style.transform = "";
}

/* ---------- Overlays ---------- */
let lastFocus, escDo = null;
function openOver(cls, html) { $("toast").style.opacity = 0; lastFocus = document.activeElement; const id = lastFocus?.dataset?.card; $("over").innerHTML = `<div class="over ${cls}" role="dialog" aria-modal="true">${html}</div>`; document.body.style.overflow = "hidden"; document.querySelector("main").inert = $("nav").inert = true; lastFocus = id ? `[data-card="${id}"]` : null; return $("over").firstChild; }
function closeOver() { const news = $("over").querySelector("[data-news]"); $("over").innerHTML = ""; document.body.style.overflow = ""; document.querySelector("main").inert = $("nav").inert = false; escDo = null; draw(); (lastFocus && document.querySelector(lastFocus))?.focus({ preventScroll: true }); if (news) giftNews(); }
function modal(html) { const o = openOver("modal", html); escDo = closeOver; o.onclick = e => { if (e.target === o || e.target.closest("[data-close]")) closeOver(); }; o.querySelector("button")?.focus({ preventScroll: true }); return o; }
addEventListener("keydown", e => { if (e.key === "Escape") escDo?.(); });

/* ---------- Opening a pack ---------- */
const BITS = { base: 0, uncommon: 14, rare: 26, legendary: 60, story: 80 }, BITC = { uncommon: ["#4FD6A0", "#FEFFEF"], rare: ["#9C8BFF", "#FF9CC2", "#FEFFEF"], legendary: ["#FFB515", "#FFE27A", "#FEFFEF", "#F2503B", "#4FD6A0"], story: RAINBOW };
function burst(host, r) { if (calm.matches || !BITS[r]) return; for (let i = 0; i < BITS[r]; i++) { const b = document.createElement("span"), a = Math.random() * 6.28, d = 150 + Math.random() * (r === "legendary" || r === "story" ? 380 : 190); b.className = "bit"; b.style.background = BITC[r][i % BITC[r].length]; if (i % 3 === 0) b.style.borderRadius = "50%"; host.append(b);
  b.animate([{ transform: "translate(-50%,-50%) scale(.4)" }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) rotate(${Math.random() * 500}deg) scale(1)`, offset: .55, opacity: 1 }, { transform: `translate(${Math.cos(a) * d * 1.1}px,${Math.sin(a) * d + 190}px) rotate(700deg) scale(.7)`, opacity: 0 }], { duration: 900 + Math.random() * 800, easing: "cubic-bezier(.15,.8,.4,1)" }).onfinish = () => b.remove(); } }
const tagOf = c => c.isNew ? '<span class="new">New</span>' : c.newFoil ? '<span class="new">New foil</span>' : "";
let drawing = false;
async function getCards(path, body, local) { if (drawing || guest()) return null; drawing = true; try { if (link) return link === "on" ? await fromServer(path, body) : null; sync(); const res = local(); if (!res) draw(); save(); return res; } finally { drawing = false; } }
async function runPack(kind) { const res = await getCards("open", { kind }, () => openPack(S, kind)); if (res) showPack(res); }
async function runExchange(r, again) { const res = await getCards("swap", { rarity: r }, () => exchange(S, r)); if (res) showPack(res, again); }
function showPack(res, again) { // again: straight to the card, no wrapper to tear
  const kind = res.kind, one = res.single, need = res.swap && CONFIG.EXCHANGE[kind];
  const back = cardBack(S.goldBack), o = openOver("", `<div class="dim"></div><div class="glow"></div><div class="stage"><h2 id="ohead">Tear it open</h2><div class="mid" id="omid"><button class="tear" type="button" id="tear" aria-label="Tear open the ${PACK_NAME[kind].toLowerCase()}"><span class="t2 packsvg">${packSVG(kind)}</span><span class="t1 packsvg">${packSVG(kind)}</span><span class="cut"></span></button></div>
    <div style="display:grid;gap:12px;justify-items:center"><div class="count" id="ocount"${one ? " hidden" : ""}>${res.cards.map(() => "<i></i>").join("")}</div><div class="row c"><button class="btn" type="button" id="onext">Tear it open</button><button class="btn plain small" type="button" id="oskip" hidden style="align-self:center">Show all</button></div></div></div>`);
  const next = $("onext"), head = $("ohead"), mid = $("omid"), tear = $("tear"); let i = -1, step = "tear", busy = false; next.focus({ preventScroll: true });
  let x0 = null, moved = 0; const cut = tear.querySelector(".cut"); // swipe across the top of the pack, or just tap it
  tear.onpointerdown = e => { x0 = e.clientX; moved = 0; try { tear.setPointerCapture(e.pointerId); } catch {} };
  tear.onpointermove = e => { if (x0 === null || step !== "tear") return; const w = tear.offsetWidth; moved = Math.abs(e.clientX - x0); cut.style.width = Math.min(100, moved / w * 140) + "%"; if (moved > w * .6) go(); };
  tear.onpointerup = tear.onpointercancel = () => { x0 = null; if (step === "tear") cut.style.width = 0; };
  tear.onclick = () => { if (step === "tear") go(); };
  next.onclick = () => go(); $("oskip").onclick = () => { if (busy) return; if (one) { closeOver(); res.swap && canExchange(S, kind) ? runExchange(kind, true) : 0; } else summary(); };
  escDo = () => { if (one || step === "sum" || step === "reward") { if (!busy) finish(); } else if (!busy) summary(); };
  async function go() {
    if (busy) return; busy = true;
    if (step === "tear") { step = "flip"; cut.style.width = "100%"; beep([[180, 0, .1], [240, .06, .1], [320, .12, .12]], "sawtooth", .05); await wait(130); tear.classList.add("go"); next.style.visibility = "hidden"; await wait(720); next.style.visibility = ""; $("oskip").hidden = one; deal(); }
    else if (step === "flip") await flip(); else if (step === "next" && one) { busy = false; return finish(); } else if (step === "next") { const f = mid.querySelector(".flip"); f.classList.add("away"); o.dataset.shown = 0; o.dataset.r = ""; await wait(260); i + 1 < res.cards.length ? deal() : summary(); }
    else if (step === "sum") rewardOr(); else if (step === "reward") rewardOr();
    busy = false;
  }
  function deal() { i++; step = "flip"; o.dataset.shown = 0; o.dataset.r = ""; const c = res.cards[i]; head.textContent = i ? "Next one" : "What's inside?"; next.textContent = "Flip";
    mid.innerHTML = `<div class="deck big"><div class="under">${res.cards.slice(i + 1).map((_, k) => `<div style="position:absolute;inset:0;transform:translate(${(k + 1) * 8}px,${(k + 1) * -8}px);z-index:${-k}">${back}</div>`).reverse().join("")}</div><button class="flip" type="button" aria-label="Flip card ${i + 1}"><span class="in"><span class="bk">${back}</span><span class="f">${cardHTML(c.id, c.foil)}${tagOf(c)}</span></span></button></div>`;
    mid.querySelector(".flip").onclick = () => go(); }
  async function flip() { const c = res.cards[i], r = rarityOf(c.id), f = mid.querySelector(".flip"), big = r === "legendary" || r === "story";
    if (big || r === "rare") { o.dataset.r = r; if (big) head.textContent = "Wait a second"; f.classList.add("tease"); await wait(big ? 760 : 380); f.classList.remove("tease"); }
    f.classList.add("on"); beep(TUNE[r]); await wait(big ? 420 : 200); o.dataset.r = r; o.dataset.shown = 1; burst(mid, r); if (big && !calm.matches) { o.classList.add("shake"); setTimeout(() => o.classList.remove("shake"), 500); }
    head.textContent = res.up ? (r === "story" ? "A Storybook card!" : `Moved up! ${RARITY[r].label}`) : one ? (c.isNew ? "New card!" : c.newFoil ? "New foil!" : "Another spare") : (c.foil ? "Foil " : "") + { base: "Base", uncommon: "Uncommon!", rare: "Rare!", legendary: "Legendary!", story: "Storybook card!" }[r]; say(`${RARITY[r].label}. ${cityOf(c.id)}. ${c.foil ? "Foil. " : ""}${c.isNew ? "New card" : c.newFoil ? "First foil of this card" : "Spare"}.`);
    $("ocount").children[i].classList.add("on"); step = "next"; if (one) { $("oskip").hidden = !res.swap || !canExchange(S, kind); $("oskip").textContent = `Open another (${plural(need, "spare")})`; } next.textContent = one ? "Done" : i + 1 < res.cards.length ? "Next card" : "See all five"; await wait(150); }
  function summary() { step = "sum"; o.dataset.r = ""; o.dataset.shown = 0; $("oskip").hidden = true; $("ocount").hidden = true; const n = res.cards.filter(c => c.isNew).length; const nf = res.cards.filter(c => c.newFoil && !c.isNew).length; head.textContent = n ? plural(n, "new card") + "!" : nf ? plural(nf, "new foil") + "!" : "All spares this time";
    mid.innerHTML = `<div class="sum">${res.cards.map(c => `<div>${cardHTML(c.id, c.foil)}${tagOf(c)}${c.foil ? '<span class="ftag">Foil</span>' : ""}</div>`).join("")}</div>`; next.textContent = res.rewards.length ? "One more thing" : "Add to binder"; next.focus({ preventScroll: true }); }
  if (again) { step = "flip"; deal(); }
  let ri = 0;
  function rewardOr() { const w = res.rewards[ri++]; if (!w) return finish(); step = "reward"; const more = ri < res.rewards.length;
    head.textContent = w.type === "friend" ? "You came from a friend" : plural(w.n, "day") + (w.type === "foil" || w.all ? " played" : " in a row"); const tier = { uncommonPack: "uncommon", rarePack: "rare", legendPack: "legendary" }[w.type]; o.dataset.r = tier || (w.type === "pack" || w.type === "friend" ? "legendary" : "rare"); o.dataset.shown = 1; burst(mid, "legendary"); beep(TUNE.legendary);
    const [art, txt] = w.type === "foil" ? [cardHTML(w.id, 1), `A new foil for your binder: ${esc(cityOf(w.id))}.`] : [`<span class="cwrap">${packSVG(w.type === "pack" || w.type === "friend" ? "held" : w.type)}</span>`, w.type === "friend" ? `You came in on ${esc(w.name)}'s link and opened your first pack, so you both get a bonus pack.` : w.type === "pack" ? "A free bonus pack is waiting for you." : `${tier === "uncommon" ? "An" : "A"} ${tier} pack is waiting for you.`];
    mid.innerHTML = `<div class="reward big">${art}<p class="lead">${txt}</p></div>`; say(txt); next.textContent = more ? "Next" : "Add to binder"; }
  function finish() { const full = res.full; closeOver(); if (!one) scrollTo(0, 0); if (full) fullBinder(); else { const left = packsReady(S).length; toast(left ? plural(left, "pack") + " still to open" : `${ownedCount(S.cur)} of ${CARD_IDS.length} cards in your binder`); } }
}
function fullBinder() { modal(`<div class="mcard big"><div class="mhold">${AURA(secretOf(S.cur.season))}${cardHTML(secretOf(S.cur.season))}</div><div class="panel"><h2>Your binder is full!</h2><p>All ${CARD_IDS.length} cards of ${seasonInfo(S.cur.season).name}. That's every city in every rarity. It earns you the secret Storybook card and gold card backs.</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>Close</button></div></div></div>`); burst($("over").firstChild, "legendary"); beep(TUNE.legendary); }

/* ---------- Turning spares into packs ---------- */
const canSwapAny = () => RARITIES.filter(r => canExchange(S, r)).length;
function drawSwap() {
  if (guest()) return $("v-swap").innerHTML = `<h1>Spares for packs</h1>` + LOGIN("Log in to swap spares", "Doubles turn into one-card packs once you have a binder.");
  $("v-swap").innerHTML = `<h1>Spares for packs</h1><p class="lead" style="margin:8px 0 18px">Turn spares into a one-card pack of the same rarity, with a ${CONFIG.SWAP_UP}% chance of a card one rarity up. It could be a new card or another spare. You always keep one of each card, and foils are never used.</p><div class="cols">${RARITIES.map(r => { const n = sparesOf(S.cur, r), miss = missingOf(S.cur, r).length, C = CONFIG.EXCHANGE[r], show = Math.max(C, Math.min(20, Math.ceil(n / C) * C));
    return `<section class="panel sw" style="--rc:${RARITY[r].color}"><div class="swp">${packSVG(r)}</div><div class="swb"><div class="top2"><h2>${RARITY[r].label}</h2><span class="pill">${plural(n, "spare")}</span></div><div class="spares" aria-hidden="true">${Array.from({ length: show }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("")}</div>
      <p class="note">${miss ? `${plural(C, "spare")} for a pack. ${plural(miss, "card")} still missing.` : `All ${CAST.length} collected.`}${r === "legendary" ? storyLeft(S.cur).length ? ` ${CONFIG.SWAP_UP}% chance of a Storybook card.` : "" : canUp(S.cur, r) ? ` ${CONFIG.SWAP_UP}% chance of ${UP[r] === "uncommon" ? "an" : "a"} ${UP[r]}.` : ""}</p>
      <div><button class="btn small" type="button" data-swap="${r}"${canExchange(S, r) ? "" : " disabled"}>${miss || canExchange(S, r) ? "Open a pack" : "Complete"}</button></div></div></section>`; }).join("")}</div>`;
}

/* Round music: a little tune of our own in A minor, played faster as the round speeds up. Each letter group is a bar of eighth notes. */
const TUNEBOOK = "A4 C5 E5 C5 F5 E5 D5 C5|B4 D5 G5 D5 E5 - B4 -|A4 C5 E5 A5 G5 E5 F5 D5|E5 G#5 B5 G#5 E5 - - -|F4 A4 C5 A4 E5 D5 C5 A4|G4 B4 D5 B4 F5 D5 B4 G4|A4 C5 F5 E5 D5 C5 B4 G#4|A4 E5 C5 E5 A5 - A4 -".split("|").flatMap(x => x.split(" ")), BASS = "A2 E3|G2 D3|A2 E3|E2 B2|F2 C3|G2 D3|D3 E3|A2 E3".split("|").map(x => x.split(" "));
const hz = n => { const m = /^([A-G])(#?)(\d)$/.exec(n); return 440 * 2 ** ((({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[m[1]] + (m[2] ? 1 : 0) + (+m[3] + 1) * 12 - 69) / 12); };
const BPM = [124, 142, 162, 184, 212], M = { at: 0, n: 0 };
function note(f, t, len, type, vol) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.setValueAtTime(vol, t + len * .6); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len + .01); }
function music(bpm, ot = 0) { // queues the notes due in the next tenth of a second. Every overtime (ot) goes up a step in pitch and adds something more nervous on top.
  if (!sound) { M.at = 0; return; } try { ac = ac || new AudioContext(); if (ac.state !== "running") { ac.resume(); return; } if (M.at < ac.currentTime) M.at = ac.currentTime + .04; const up = 2 ** (Math.min(ot, 7) / 12);
    while (M.at < ac.currentTime + .13) { const step = 30 / bpm, i = M.n % TUNEBOOK.length, p = TUNEBOOK[i], bass = hz(BASS[i >> 3][i >> 1 & 1]) * up; if (p !== "-") { note(hz(p) * up, M.at, step * .92, "square", .028); if (ot > 1) note(hz(p) * up * 2, M.at + step / 2, step * .4, "square", .012); }
      if (i % 2 === 0) note(bass, M.at, step * 1.5, "triangle", .085); else { note(5200, M.at, .025, "square", .006); if (ot) note(bass * 2, M.at, step * .7, "triangle", .06); }
      if (ot) note(5200, M.at + step / 2, .02, "square", .005); if (ot > 1 && i % 4 === 2) note(190, M.at, .07, "sawtooth", .03); // a rattle, then a snare
      if (ot > 2 && i % 2 === 0) note((i % 4 ? 622 : 880) * up, M.at, step * 1.8, "sawtooth", .011); // and a siren
      M.at += step; M.n++; } } catch {}
}
const BPM_OT = n => [0, 236, 262, 290, 312, 330][Math.min(5, n)];

/* ---------- The game. The rules are in round.js; this part draws it and reads the finger, mouse or keys. ---------- */
let W = 0, H = 0;
const G = { on: false, R: null, M: null, want: .5, pops: [], keys: {}, raf: 0, turn: 0, shake: 0, paused: false, done: null, swish: [] };
const img = svg => { // drawn once to a small canvas, so each frame only copies pixels
  const i = new Image(), c = document.createElement("canvas"); c.width = c.height = 240; c.ready = false;
  i.onload = () => { c.getContext("2d").drawImage(i, 0, 0, 240, 240); c.ready = true; if (!G.on) paint(); }; i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); return c; };
const sprite = (inner, vb = "-24 -24 48 48") => img(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="${vb}">${inner}</svg>`);
const WHISTLE = `<path d="M-19-9H4A15 15 0 1 1-9 8L-10 1H-19Z" fill="#C9D6DB" ${S5.replace('"5"', '"4"')}/><circle cx="4" cy="6" r="6" fill="${INK}"/><path d="M-4-14V-19M4-15V-21M12-13L15-18" stroke="${INK}" stroke-width="3.500" stroke-linecap="round"/>`;
const BRICK = P("M-20-10H20V12H-20Z", "#D9603B", 4) + L("M-20 1H20M-6-10V1M8 1V12", INK, 3) + shine("M-16-7H-9V-3H-16Z"), ICE = P("M-15-12L4-18L17-9V10L-2 18L-16 9Z", "#A9E6FF", 4) + L("M-15-12L-2-4L17-9M-2-4V18", INK, 3) + shine("M-12-6L-5-2V6L-12 2Z");
const NET = "M50 84 L66 146M66 86 L78 152M84 88 L92 155M100 88V156M116 88 L108 155M134 86 L122 152M150 84 L134 146M52 88 L92 152M68 90 L110 154M90 90 L128 150M148 88 L108 152M132 90 L90 154M110 90 L72 150M58 112H142M64 134H136";
const SPR = { ball: sprite(ball(0, 0, 20)), gold: sprite(ball(0, 0, 20, "#FFD23F") + spark(-11, -12, 8) + spark(13, 10, 6)), whistle: sprite(WHISTLE), brick: sprite(BRICK), ice: sprite(ICE),
  back: sprite(R(30, 4, 140, 80, 10, "#fff") + R(74, 32, 52, 40, 4, "none") + `<path d="M46 82A54 13 0 0 1 154 82" fill="none" stroke="${INK}" stroke-width="15"/><path d="M46 82A54 13 0 0 1 154 82" fill="none" stroke="#F2673A" stroke-width="7"/>`, "10 0 180 180"),
  rim: sprite(L(NET, INK, 9) + L(NET, "#fff", 4) + `<path d="M46 82A54 13 0 0 0 154 82" fill="none" stroke="${INK}" stroke-width="16" stroke-linecap="round"/><path d="M46 82A54 13 0 0 0 154 82" fill="none" stroke="#F2673A" stroke-width="7.500" stroke-linecap="round"/>`, "10 0 180 180") };
const RULES = [`Move the hoop under the basketballs. Baskets are ${HOOP.basket} points. Gold balls cut across the court and are ${HOOP.gold}.`, `Get under the middle of the ball. If it catches the rim it bounces, and you can still catch it on the way down.`, `There are ${HOOP.quarters} quarters of ${HOOP.quarter} seconds. Each one is faster, and the last ${HOOP.rush} seconds are faster still.`, `Catch ${HOOP.run} balls in a row for ${HOOP.runPays} bonus points, and again at every ${HOOP.run} after that. Missing a ball or catching anything else starts your streak over.`, `Every ${HOOP.every} points earns ${HOOP.more} seconds of overtime. There's no limit, but each one is faster than the last, and things stop falling straight.`, `Dodge the rest. A whistle costs ${HOOP.cost.whistle} point, a brick costs ${HOOP.cost.brick}, and ice freezes your hoop for a second. Bricks start in the 2nd quarter and ice in the 3rd.`];
const KEYS = [`+${HOOP.basket}`, `+${HOOP.gold}`, `-${HOOP.cost.whistle}`, `-${HOOP.cost.brick}`, "Freeze"];
const cv = $("cv"), cx = cv.getContext("2d"); function sizeCourt() { const r = $("court").getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); W = $("court").clientWidth; H = $("court").clientHeight; if (!r.width) return; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); hud(); paint(); }
const courtRO = new ResizeObserver(sizeCourt); courtRO.observe($("court"));
const num = n => n.toLocaleString("en-US");
const otName = n => n > 1 ? nth(n) + " overtime" : "Overtime";
function hud() {
  const R = G.R || newRound(""), q = quarterOf4(R), n = overtimeNo(R), left = Math.max(0, Math.ceil(((n ? R.end : q * HOOP.quarter * HOOP.tps) - R.t) / HOOP.tps));
  $("cscore").textContent = num(R.score); $("cmult").textContent = n ? (n > 1 ? n : "") + "OT" : "Q" + q; $("cpage").textContent = ":" + String(left).padStart(2, "0"); $("cpage").dataset.low = G.on && paceNo(R) === 4 ? 1 : 0;
  $("tbar").style.width = (R.score - R.mark + HOOP.every) / HOOP.every * 100 + "%"; $("tnote").textContent = `${num(Math.max(0, R.mark - R.score))} to ${R.ot ? "more " : ""}overtime`;
  const on = R.streak && (R.streak % HOOP.run || HOOP.run), p = $("pips"); if (p.dataset.n !== R.streak + "") { p.dataset.n = R.streak; p.innerHTML = Array.from({ length: HOOP.run }, (_, i) => `<i${i < on ? ' class="on"' : ""}></i>`).join(""); p.classList.toggle("hot", R.streak >= HOOP.run); $("snote").textContent = `Streak ${num(R.streak)}`; }
  $("knob").style.transform = `translateX(${Math.max(42, Math.min(W - 42, (G.on ? G.want : R.x) * W))}px)`; }
const recap = D => `You made ${plural(D.caught, "basket")}, ${D.top} in a row at best${D.runs ? `, for ${D.runs * HOOP.runPays} bonus points` : ""}${D.boards ? `, and caught ${D.boards} off the rim` : ""}.${D.ot ? ` You earned ${plural(D.ot, "overtime")}.` : ""}`;
function drawPlay() {
  $("gtitle").textContent = CONFIG.GAME; $("ckey").innerHTML = [ball(0, 0, 20), ball(0, 0, 20, "#FFD23F"), WHISTLE, BRICK, ICE].map((s, i) => `<span><svg viewBox="-24 -24 48 48">${s}</svg>${KEYS[i]}</span>`).join(""); $("rules").innerHTML = RULES.map(t => `<li>${t}</li>`).join("");
  $("cintro").textContent = guest() ? "The arcade game. Play as many rounds as you like, and log in to add your high score to the leaderboard." : `The arcade game. Play as many rounds as you like. Your first one each day adds a pack to your ${CONFIG.GAME_NAME}, and your best one goes on the leaderboard.`; drawBoard(); hud(); if (G.on) return;
  const D = G.done, best = S.stats.best, how = touch() ? "Slide your thumb on the bar under the court to move the hoop." : "Move the hoop with your mouse or the arrow keys. Press P to pause."; $("cmsg").hidden = false;
  if (guest()) { $("cmsg").innerHTML = `<h2>${D ? num(D.score) + " points" : "Ready to play?"}</h2><p>${D ? recap(D) + (best > D.score ? ` Your high score is ${num(best)}.` : " That's your high score.") : how}</p><div class="row c"><button class="btn" type="button" data-round="1">${D ? "Play again" : "Play"}</button>${shareScore(D)}</div>${D ? `<a class="btn small plain" href="${CONFIG.LOGIN_URL}">Log in to add your high score to the leaderboard</a>` : ""}`; return sizeCourt(); }
  const T = S.today.round, line = D ? recap(D) + (D.score && D.score >= best ? " That's your best round yet!" : D.score && D.score >= T.best ? " That's your best today." : ` Your best today is ${num(T.best)}.`) : T.n ? `Your best today is ${num(T.best)}. Think you can beat it?` : how;
  $("cmsg").innerHTML = `<h2>${D ? num(D.score) + " points" : T.n ? "Go again?" : "Ready to play?"}</h2><p>${line}</p><div class="row c">${packReady(S, "hoop") ? `<button class="btn" type="button" data-open="hoop">Open your pack</button>` : ""}<button class="btn${packReady(S, "hoop") ? " small plain" : ""}" type="button" data-round="1">${D || T.n ? "Play again" : "Play"}</button>${shareScore(D)}</div>`; sizeCourt();
}
let starting = false;
async function startPlay() {
  if (G.on || starting) return; starting = true; let seed = "round " + Math.random();
  try {
    if (guest()) { try { seed = (await (await fetch("/api/guest", { method: "POST", signal: AbortSignal.timeout(4000) })).json()).seed || seed; } catch {} }
    else if (link) { await sendRound(); if (waiting) return; const b = await ask("start"); if (!take(b)) { if (b.error !== "who") toast("Can't reach the leaderboard. Try again in a moment."); return draw(); } if (!b.seed) return draw(); seed = b.seed; }
    else sync();
  } finally { starting = false; }
  Object.assign(G, { on: true, seed, R: newRound(seed), swish: [], M: newMoves(), want: .5, pops: [], keys: {}, turn: 0, shake: 0, paused: false, count: 0, done: null, left: 0, slow: 16, cheer: 0, t: performance.now() }); M.n = 0; M.at = 0; $("cmsg").hidden = true; $("pause").disabled = false; $("court").classList.add("play"); $(touch() ? "cab" : "court").scrollIntoView({ block: touch() ? "end" : "center", behavior: calm.matches ? "auto" : "smooth" }); hud(); G.raf = requestAnimationFrame(tick);
}
function roar(len, vol) { // the crowd: soft filtered noise that swells and fades
  if (!sound || !ac || ac.state !== "running") return; try { const n = ac.sampleRate * len, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0), t = ac.currentTime; for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; const o = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); o.buffer = b; f.type = "bandpass"; f.frequency.value = 900; f.Q.value = .6; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(vol, t + len * .3); g.gain.linearRampToValueAtTime(.0001, t + len); o.connect(f).connect(g).connect(ac.destination); o.start(t); } catch {} }
/* What the court says as each quarter and overtime starts. After the first overtime the lines are shuffled, never the same one twice in a row. */
const CALLS = ["", "", "You're heating up!", "Pressure is building!", "Down to the wire!"], OT_CALLS = ["Crunch time!", "Don't give up!", "Everyone's watching!"]; let lastCall = "";
const callFor = n => { if (n < 5) return CALLS[n]; if (n === 5) return lastCall = "We're in OT!"; const from = OT_CALLS.filter(c => c !== lastCall); return lastCall = from[Math.floor(Math.random() * from.length)]; };
const shout = (a, b, tune, hold = .8) => { roar(1.800, .025 + .012 * Math.min(6, quarterOf4(G.R) + overtimeNo(G.R))); G.turn = hold; G.shout = [a, b]; beep(tune, "square", .06); say(`${a}. ${b}`); };
function endPlay() { // the round is over, or the person left it
  if (!G.on) return; G.on = G.paused = false; G.count = 0; $("pause").disabled = true; cancelAnimationFrame(G.raf); $("court").classList.remove("play"); const sum = G.done = roundSum(G.R), moves = packMoves(G.M, G.R.t);
  if (guest()) { let old = null; try { old = JSON.parse(localStorage.getItem(GUEST)); } catch {} if (sum.score && /^g\./.test(G.seed) && !(old && old.day === S.today.d && old.score >= sum.score)) try { localStorage.setItem(GUEST, JSON.stringify({ day: S.today.d, score: sum.score, seed: G.seed, moves })); } catch {} S.stats.best = Math.max(S.stats.best, sum.score); }
  else { if (link) { pend({ seed: G.seed, moves }); sendRound(); } endRound(S, sum.score); }
  save(); beep(TUNE.rare); say(`Round over. ${sum.score} points.`);
}
/* The finished round waits on the device until the server has it, so a lost connection doesn't lose the score. */
const PEND = "tome_round"; let waiting = null; const pend = r => { waiting = r; try { r ? localStorage.setItem(PEND, JSON.stringify({ ...r, sid })) : localStorage.removeItem(PEND); } catch {} };
let sending = null; const sendRound = () => sending = sending || postRound().finally(() => sending = null); // one at a time
async function postRound() { if (!waiting) { try { const p = JSON.parse(localStorage.getItem(PEND)); if (p && p.sid === sid) waiting = p; } catch {} } if (!waiting || !sid) return; const b = await ask("finish", { seed: waiting.seed, moves: waiting.moves }); if (b.error === "busy" || b.error === "slow") { toast("Your score is saved here and will be sent when you're back online."); return; } pend(null); if (b.error === "round") return toast("That round didn't come through, so it wasn't counted."); if (take(b) && !G.on && !starting && !$("over").firstChild) draw(); }
/* Pausing covers the court, so a break can't be used to plan ahead, and coming back starts with a short count. Starting over ends the round the usual way, so its score still counts if it's the best one. */
function pauseRound() {
  if (!G.on || G.paused) return; G.paused = true; G.keys = {}; G.held = null; rail.classList.remove("held"); $("pause").disabled = true;
  $("cmsg").innerHTML = `<h2>Paused</h2><p>You have ${plural(G.R.score, "point")}. If you start over, this score still counts if it's your best.</p><div class="row c"><button class="btn" type="button" id="resume">Keep playing</button><button class="btn small plain" type="button" id="again">Start over</button></div>`; $("cmsg").hidden = false; paint(); $("resume").focus({ preventScroll: true }); say("Paused"); }
function resumeRound() { if (!G.on || !G.paused) return; G.paused = false; G.count = 2.1; G.said = 0; G.want = G.R.x; G.t = performance.now(); $("cmsg").hidden = true; $("pause").disabled = false; }
async function restartRound() { if (!G.on) return; endPlay(); $("cmsg").innerHTML = `<h2>Starting over</h2>`; await startPlay(); G.on ? drawBoard() : draw(); }
function tick(t) {
  if (!G.on) return; const R = G.R; G.slow = G.slow * .95 + Math.min(100, t - G.t) * .05; const gone = (t - G.t) / 1000; G.left = Math.min(.1, G.left + gone); G.t = t; if (G.count > 0 && !G.paused) { const n = Math.ceil(G.count / .7); G.count -= Math.min(.1, gone); G.left = 0; if (n !== G.said) { G.said = n; beep([[n > 1 ? 523 : 784, 0, .09]], "square", .05); } } else if (G.paused) G.left = 0; else music(overtimeNo(R) ? BPM_OT(overtimeNo(R)) : BPM[paceNo(R)], overtimeNo(R));
  while (G.left >= 1 / HOOP.tps && !R.over) { G.left -= 1 / HOOP.tps; if (G.keys.ArrowLeft) G.want -= .0245; if (G.keys.ArrowRight) G.want += .0245; G.want = Math.max(.04, Math.min(.96, G.want)); stepRound(R, noteMove(G.M, R.t, G.want));
    for (const e of R.ev) { if (e.k === "time") shout("Overtime earned!", `+${HOOP.more} seconds`, TUNE.legendary); else if (e.k === "quarter") shout(e.n > 4 ? otName(e.n - 4) : ["", "", "2nd quarter", "3rd quarter", "4th quarter"][e.n], callFor(e.n), [[784, 0, .1], [784, .13, .1], [1047, .26, .25]], 1.3); else if (e.k === "rush") shout(`Final ${HOOP.rush}`, "Hold on!", [[988, 0, .08], [988, .1, .08], [988, .2, .16]]); else if (e.bad) { G.shake = 1; G.pops.push({ x: e.x, t: e.k === "ice" ? "Frozen" : e.k === "brick" ? `Brick ${e.pts || 0}` : `Foul ${e.pts || 0}`, l: .9, bad: true }); beep(e.k === "ice" ? [[1200, 0, .08], [900, .07, .15]] : [[150, 0, .2]], "square", .07); } else if (e.k === "miss") { if (e.was >= HOOP.run / 2) G.pops.push({ x: e.x, t: "Streak over", l: .8, small: true }); } else if (e.k === "run") { roar(1.2, .04); G.pops.push({ x: R.x, t: `${e.n} in a row! +${HOOP.runPays}`, l: 1.3, run: true }); beep([[784, 0, .07], [988, .07, .07], [1319, .14, .2]], "square", .06); say(`${e.n} in a row. ${HOOP.runPays} bonus points.`); } else if (e.k === "rim") { G.clank = 1; G.pops.push({ x: e.x, t: "Off the rim!", l: .7, small: true }); beep([[310, 0, .05], [233, .03, .09]], "square", .06); } else { G.cheer = 1; G.swish.push({ k: e.k, d: e.x - R.x, t: 0 }); G.pops.push({ x: e.x, t: (e.back ? "Rebound +" : "+") + e.pts, l: .8, clean: e.back }); beep(e.k === "gold" ? TUNE.rare : [[440 + 40 * Math.min(10, R.streak), 0, .08]], "triangle", .07); } } }
  const dt = 1 / 60; G.pops = G.pops.filter(p => (p.l -= dt) > 0); G.swish = G.swish.filter(p => (p.t += dt * 3.4) < 1); G.turn = Math.max(0, G.turn - dt / 1.3); G.shake = Math.max(0, G.shake - dt * 3); G.clank = Math.max(0, (G.clank || 0) - dt * 4); G.cheer = Math.max(0, (G.cheer || 0) - dt * 1.6); hud(); paint();
  if (R.over) { endPlay(); setTimeout(() => { if (view === "play" && !G.on && !$("over").firstChild) draw(); }, calm.matches ? 0 : 650); } else G.raf = requestAnimationFrame(tick);
}

$("nform").addEventListener("submit", async e => { e.preventDefault(); const told = t => { $("nsaid").textContent = t; }, who = $("nwho").value.trim(), hold = $("nhold").checked; if (!who) return told("Type the name to reset first.");
  if (!link) return told("In this preview there's nobody to reset."); const b = await ask("admin", { reset: { who, hold } }); if (!b.desk) return told("That may not have gone through. Try again in a moment."); desk = b.desk; drawGift();
  if (!b.reset) return told("Nobody with a binder has that name or ID."); $("nform").reset(); told(`${b.reset.from} is now ${b.reset.to}. ${b.reset.hold ? "They can't type a new name." : "They can still type a new name."}`); load(); loadBoard(); });

/* ---------- The weekly leaderboard ---------- */
let board = null, nick = "", naming = false, typed = "", nameSaid = "";
const NAME_SAYS = { short: `Use at least ${NAME.min} characters, with two letters or more.`, long: `Use ${NAME.max} characters at most.`, chars: "Use letters, numbers, spaces, hyphens and apostrophes.", digits: "Use four numbers at most.", words: "That name can't be used here. Try another one.", taken: "Someone already has that name. Try another one.", held: "You can't type a name right now, but you can still pick a made-up one.", slow: "That's a lot of tries. Wait a minute, then try again.", busy: "That didn't save. Try again in a moment." };
/* Everyone starts with a made-up name. They can type their own or get another made-up one. */
function nameBox() { const me = link ? nick : S.nick || "Dusty Page 4", typeIt = !(link && S.noName);
  if (!naming || !typeIt) return `<div class="namebox"><p class="note">Others see you as <b>${esc(me)}</b>.</p><button class="btn small plain" type="button" id="${typeIt ? "rename" : "renick"}">${typeIt ? "Change my name" : "Pick another name for me"}</button></div>`;
  return `<form class="namebox open" id="nameform"><label for="nameto">Your leaderboard name</label><div class="row"><input id="nameto" maxlength="${NAME.max}" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type a nickname" value="${esc(typed)}" aria-describedby="namehint namesaid"><button class="btn small" type="submit">Save</button></div><p class="note" id="namehint">Use a nickname, not your full name. Everyone who plays can see it.</p><p class="note" id="namesaid" role="status"><b>${esc(nameSaid)}</b></p><div class="row"><button class="textbtn" type="button" id="renick">Pick one for me</button><button class="textbtn" type="button" id="noname">Cancel</button></div></form>`; }
async function setName(name) { const said = t => { nameSaid = t; drawBoard(); if (naming) $("nameto")?.focus({ preventScroll: true }); }; let b;
  if (name !== undefined) { const t = tidyName(name); if (t.error) return said(NAME_SAYS[t.error]); name = t.name; }
  if (link) { b = await ask("nick", name === undefined ? {} : { name }); if (b.error === "who") return take(b); if (b.error) return said(NAME_SAYS[b.error] || NAME_SAYS.busy); nick = b.nick; board = b.board; } else { S.nick = name || ["Paperback Hooper 12", "Golden Quill 31", "Cosmic Layup 7"].find(n => n !== S.nick); save(); }
  naming = false; typed = nameSaid = ""; drawBoard(); toast(`You're ${link ? nick : S.nick} on the leaderboard.`); }
document.addEventListener("input", e => { if (e.target.id === "nameto") { typed = e.target.value; if (nameSaid) { nameSaid = ""; $("namesaid").textContent = ""; } } });
document.addEventListener("submit", e => { if (e.target.id === "nameform") { e.preventDefault(); setName(typed); } });
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], dayName = d => DAYS[(new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7];
/* Made-up players, only for the private preview, so the board has something on it. */
function sampleBoard(w) { const r = seeded("board" + w.k), A = ["Dusty", "Golden", "Midnight", "Hardcover", "Cosmic", "Velvet", "Thunder", "Marble", "Copper", "Swift"], B = ["Bookworm", "Chapter", "Novel", "Footnote", "Librarian", "Inkwell", "Quill", "Hooper", "Sixth Man", "Layup"], day = daysBetween(w.k, S.today.d), days = day < 0 || day > 6 ? 7 : day + 1, all = [];
  for (let i = 0; i < 14; i++) { const name = `${A[i % 10]} ${B[Math.floor(r() * 10)]} ${1 + Math.floor(r() * 99)}`, skill = 30 + 110 * r(); for (let d = 0; d < days; d++) if (r() < .6) all.push({ name, day: addDays(w.k, d), score: Math.round(skill * (.6 + r() * .8)) }); }
  for (const [d, score] of Object.entries(w.days)) all.push({ name: "You", day: d, score, me: true });
  all.sort((a, b) => b.score - a.score); all.forEach((p, i) => p.place = i && all[i - 1].score === p.score ? all[i - 1].place : i + 1); return { week: w.k, of: all.length, top: all.filter(p => p.place <= CONFIG.BOARD.show), mine: all.filter(p => p.me), sample: true }; }
function settleHere() { if (link || !S.due) return; if (CONFIG.ACCOUNTS) S.due = null; else { const b = sampleBoard(S.due), m = b.mine[0]; settleWeek(S, m ? { place: m.place, of: b.of, score: m.score } : null); } save(); }
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
function drawBoard() {
  const b = CONFIG.ACCOUNTS ? board : sampleBoard(S.week), end = addDays(S.week.k, 6), K = CONFIG.BOARD; let from = 1; const rewards = K.packs.map(p => { const t = `<div><h3>${from === p.to ? nth(p.to) : `${nth(from)} to ${nth(p.to)}`}</h3><ul>${[["packs", "bonus"], ["tales", "Storybook"], ["legends", "legendary"], ["rares", "rare"]].filter(([k]) => p[k]).map(([k, w]) => `<li>${w} ${p[k] > 1 ? "packs" : "pack"} (${p[k]})</li>`).join("")}</ul></div>`; from = p.to + 1; return t; }).join("");
  const row = p => `<li class="${p.me ? "me" : ""}${p.place <= 3 ? " p" + p.place : ""}"><i>${p.place}</i><span>${esc(p.me ? "You" : p.name)}</span><em>${dayName(p.day)}</em><b>${num(p.score)}</b></li>`;
  const mine = guest() ? "" : `<div class="week" aria-label="Your best score each day">${DAYS.map((n, i) => { const d = addDays(S.week.k, i), v = S.week.days[d]; return `<div class="${d === S.today.d ? "now" : ""}${v ? " on" : ""}"><span>${n}</span><b>${v ? num(v) : d < S.today.d ? "&ndash;" : ""}</b></div>`; }).join("")}</div>`;
  const typing = document.activeElement?.id === "nameto"; // a fresh board keeps what is being typed
  $("board").innerHTML = `<div class="bdtop"><h2>This week's top scores</h2><span class="pill">Ends ${dayName(end) === "Sun" ? "Sunday" : end}</span></div>${mine}<p class="note">Your best score of each day goes on the board, so you can be on it up to seven times a week. ${b?.sample ? "<b>These are sample players for the preview.</b>" : ""}</p>`
    + (CONFIG.ACCOUNTS && !link ? `<p style="margin-top:12px"><a class="btn small plain" href="${CONFIG.LOGIN_URL}">Log in to add your high score to the leaderboard</a></p>` : nameBox())
    + (b ? b.top.length ? `<ol class="ranks">${b.top.map(row).join("")}${b.mine.length && !b.top.some(p => p.me) ? `<li class="gap" aria-hidden="true"></li>${row(b.mine[0])}` : ""}</ol>` : `<p class="note"><b>Nobody has played yet this week.</b></p>` : `<p class="note">Getting the board.</p>`);
  if (naming && typing) { const i = $("nameto"); i.focus({ preventScroll: true }); i.setSelectionRange(typed.length, typed.length); }
  $("rewards").innerHTML = rewards;
}
async function loadBoard() { if (!CONFIG.ACCOUNTS) return; let b; if (link) b = await ask("board"); else try { b = await (await fetch("/api/board", { method: "POST" })).json(); } catch {} if (b && b.board) { board = b.board; if (view === "play" && !G.on) drawBoard(); } }
function weekNews() { const L = S.last; if (!L || L.seen || !L.place) giftNews(); if (!L || L.seen || $("over").firstChild || G.on || (link && link !== "on")) return; L.seen = true; save(); if (link) ask("me", { saw: 1 }); if (!L.place) return;
  const got = giftText({ packs: L.packs, tales: L.tale, legends: L.legend, rares: L.rare });
  modal(`<div class="mcard"><div class="panel"><h2>You finished ${nth(L.place)}</h2><p><span data-news></span>Your best round last week, ${num(L.score)} points, was ${nth(L.place)} of ${plural(L.of, "score")} on the board. ${L.packs ? `${got[0].toUpperCase() + got.slice(1)} ${/ and |^[^1]/.test(got) ? "are" : "is"} waiting for you.` : `The top ${CONFIG.BOARD.show} get bonus packs, and a new board has started.`}</p><div class="row" style="margin-top:14px"><button class="btn small" type="button" data-close>${L.packs ? "Nice" : "Close"}</button></div></div></div>`); if (L.packs) burst($("over").firstChild, "legendary"); }

/* The arena. A few early fans in the first quarter, more in the second, a full house in the third, everyone on their feet in the fourth, and jumping in overtime. */
const FILL = [.15, .5, 1, 1, 1, 1, 1], ROWS = 8, SKINS = ["#F6CFA8", "#E3AC7C", "#C68550", "#94592F", "#643A20"], SHIRTS = ["#FEFFEF", "#FFB515", "#14946D", "#5CC8FF", "#FF7E9D", "#9C8BFF", "#F2673A"], HAIRS = ["#2A1B16", "#4A2D1C", "#8A5A2C", "#D9A441", "#1B1B22", "#9B9B9B"];
let scene = null;
function fan(g, x, y, s, rnd, tone, up, wild) { // one fan, seen from the court: feet hidden behind the row in front
  const pick = a => a[Math.floor(rnd() * a.length)], c = a => mix(pick(a), tone, .3), skin = c(SKINS), shirt = c(SHIRTS), hair = c(HAIRS), top = y - s * (up ? 1.12 : .72), hands = up && rnd() < wild, foam = hands && rnd() < .14, line = mix(tone, "#000000", .45); g.lineJoin = g.lineCap = "round";
  if (hands) for (const d of [-1, 1]) { const hx = x + d * s * (.42 + rnd() * .1), hy = top - s * (.34 + rnd() * .22); for (const [w, k] of [[.23, line], [.14, skin]]) { g.strokeStyle = k; g.lineWidth = s * w; g.beginPath(); g.moveTo(x + d * s * .3, top + s * .5); g.lineTo(hx, hy); g.stroke(); }
    if (foam && d > 0) { g.fillStyle = mix("#FFB515", tone, .15); g.strokeStyle = line; g.lineWidth = s * .06; g.beginPath(); g.roundRect(hx - s * .17, hy - s * .3, s * .34, s * .36, s * .1); g.roundRect(hx - s * .09, hy - s * .62, s * .17, s * .4, s * .08); g.fill(); g.stroke(); } }
  g.strokeStyle = line; g.lineWidth = s * .07; g.fillStyle = shirt; g.beginPath(); g.roundRect(x - s * .37, top + s * .34, s * .74, s * (up ? 1.7 : .56), s * .24); g.fill(); g.stroke();
  g.fillStyle = skin; g.beginPath(); g.arc(x, top + s * .08, s * .27, 0, 7); g.fill(); g.stroke(); g.fillStyle = hair; g.beginPath(); g.arc(x, top + s * .04, s * .28, Math.PI * (rnd() < .3 ? .9 : 1.02), Math.PI * (rnd() < .3 ? 2.1 : 1.98)); g.fill();
  g.fillStyle = line; for (const d of [-1, 1]) { g.beginPath(); g.arc(x + d * s * .1, top + s * .1, s * .034, 0, 7); g.fill(); } if (up) { g.beginPath(); g.arc(x, top + s * .19, s * .075, 0, Math.PI); g.fill(); }
}
function makeScene(stage) {
  const C = SKY[stage], k = cv.width / W, sheet = (w, h) => { const c = document.createElement("canvas"); c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); const g = c.getContext("2d"); g.scale(k, k); return [c, g]; }, [back, g] = sheet(W, H), deck = H - 58, big = Math.max(25, Math.min(38, W / 12.500)), rows = [];
  const wall = g.createLinearGradient(0, 0, 0, H); wall.addColorStop(0, C[0]); wall.addColorStop(1, C[1]); g.fillStyle = wall; g.fillRect(0, 0, W, H); g.globalAlpha = C[3] ? .1 : .28; g.fillStyle = "#fff"; for (let x = -H; x < W + H; x += 150) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + H * .7, 0); g.lineTo(x + H * .7 + 70, 0); g.lineTo(x + 70, H); g.fill(); } g.globalAlpha = 1;
  const rnd = seeded("crowd"), up = stage > 2, wild = [0, 0, 0, .3, .55, .75, .9][stage]; let y = deck - big * .1; const at = []; for (let j = 0; j < ROWS; j++) { const s = big * (1 - j * .06); at.unshift([y, s]); y -= s * .68; }
  g.fillStyle = mix(C[2], C[1], .25); g.beginPath(); g.moveTo(0, at[0][0] - at[0][1] * .5); g.lineTo(W, at[0][0] - at[0][1] * .5); g.lineTo(W, H); g.lineTo(0, H); g.fill(); g.strokeStyle = mix(C[2], "#000000", .3); g.lineWidth = 4; g.beginPath(); g.moveTo(0, at[0][0] - at[0][1] * .5); g.lineTo(W, at[0][0] - at[0][1] * .5); g.stroke();
  at.forEach(([y, s], j) => { const gap = s * .93, n = Math.ceil(W / gap) + 1, off = j % 2 ? gap / 2 : 0, high = s * 2.1, two = [sheet(W, high + s), sheet(W, high + s)];
    g.fillStyle = mix(C[2], "#000000", .12 + .02 * j); g.fillRect(0, y - s * .1, W, s * .8); for (let i = 0; i < n; i++) { const x = i * gap - off + gap * .3; g.fillStyle = C[2]; g.beginPath(); g.roundRect(x - s * .36, y - s * .5, s * .72, s * .6, s * .14); g.fill(); g.strokeStyle = mix(C[2], "#000000", .3); g.lineWidth = 1.500; g.stroke();
      const here = rnd() < FILL[stage], own = seeded("fan" + j + "." + i); if (here) fan(two[i % 2][1], x + (own() - .5) * s * .14, high, s, own, C[2], up, wild); }
    rows.push({ y: y - high + s * .12, h: high + s, s, two: two.map(t => t[0]) }); });
  const [front, f] = sheet(W, H); f.fillStyle = "#0D7959"; f.fillRect(0, H - 62, W, 17); f.fillStyle = "#FFB515"; for (let x = 14; x < W; x += 46) { f.beginPath(); f.arc(x, H - 54, 3.400, 0, 7); f.fill(); } f.fillStyle = "#E0A35E"; f.fillRect(0, H - 46, W, 46); f.strokeStyle = "#B87838"; f.lineWidth = 3; f.beginPath(); for (let i = -4; i < W / 60 + 4; i++) { f.moveTo(i * 60 + 16, H - 46); f.lineTo(i * 60, H); } f.moveTo(0, H - 24); f.lineTo(W, H - 24); f.stroke(); f.strokeStyle = INK; f.lineWidth = 4; f.beginPath(); f.moveTo(0, H - 62); f.lineTo(W, H - 62); f.moveTo(0, H - 46); f.lineTo(W, H - 46); f.stroke();
  const [still, q] = sheet(W, H); q.drawImage(back, 0, 0, W, H); for (const r of rows) for (const c of r.two) q.drawImage(c, 0, r.y, W, r.h); // the whole crowd in one picture, for when nobody is moving
  return { w: W, h: H, s: stage, back, rows, front, still };
}
function drawScene(R, n, stage) { // the crowd hops for every basket, and keeps jumping to the beat in overtime. On a phone that can't keep up, it stands still
  if (!scene || scene.w !== W || scene.h !== H || scene.s !== stage) scene = makeScene(stage);
  if (calm.matches || !G.on || G.slow > 24 || !(n || G.cheer)) return cx.drawImage(scene.still, 0, 0, W, H); cx.drawImage(scene.back, 0, 0, W, H); const t = R.t / HOOP.tps, beat = n ? BPM_OT(n) / 120 : 0;
  scene.rows.forEach((r, j) => r.two.forEach((c, o) => { const hop = n ? Math.abs(Math.sin(Math.PI * t * beat + o * 1.57 + j * .5)) * r.s * Math.min(.34, .12 + .06 * n) : G.cheer * Math.abs(Math.sin(G.cheer * 6 + o * 1.200 + j * .6)) * r.s * .24; cx.drawImage(c, 0, r.y - hop, W, r.h); }));
}
/* The arena walls and lights: daylight in the first quarter, then blue, green, gold, orange, red and brighter red. [top of the wall, bottom, seats, light] */
const SKY = [["#6FCDEB", "#D9F4E6", "#4FAE9B", null], ["#274B9B", "#8FC6F2", "#1C3677", "#7CC4FF"], ["#0C5A4D", "#8ADDB0", "#084037", "#7DFFB8"], ["#C27F08", "#FFEBA0", "#8A5A0A", "#FFF0A8"], ["#A83A08", "#FFA24D", "#6A230A", "#FFBE73"], ["#5E0A18", "#E8493F", "#3A0610", "#FF6B5E"], ["#7D0014", "#FF3B30", "#4A000C", "#FF5A4A"]];
function lights(R, n, C) { // beams from above that sweep with the clock. They swing faster and glow brighter in each overtime, but never flash.
  if (!C[3]) return; const still = calm.matches, t = R.t / HOOP.tps, sway = still ? 0 : [.5, 1, 1.5, 2.1][Math.min(3, n)], glow = n ? .34 + .05 * Math.min(4, n) + (still ? 0 : .09 * Math.sin(t * Math.min(9, 4 + 2 * n))) : .3;
  cx.save(); cx.globalCompositeOperation = "screen"; for (let i = 0; i < 4; i++) { const x = W * (.08 + i * .28), a = Math.sin(t * sway + i * 1.7) * (.26 + .05 * Math.min(4, n)) + (i < 2 ? .16 : -.16), L = H * 1.15, g = cx.createLinearGradient(x, 0, x + Math.sin(a) * L, L); g.addColorStop(0, C[3]); g.addColorStop(1, C[3] + "00"); cx.globalAlpha = glow; cx.fillStyle = g; cx.beginPath(); cx.moveTo(x - 7, -4); cx.lineTo(x + 7, -4); cx.lineTo(x + Math.sin(a + .15) * L, Math.cos(a) * L); cx.lineTo(x + Math.sin(a - .15) * L, Math.cos(a) * L); cx.fill(); }
  cx.restore(); for (let i = 0; i < 4; i++) { const x = W * (.08 + i * .28); cx.fillStyle = INK; cx.beginPath(); cx.roundRect(x - 13, -8, 26, 17, 5); cx.fill(); cx.fillStyle = C[3]; cx.beginPath(); cx.ellipse(x, 9, 9, 4.500, 0, 0, 7); cx.fill(); }
  if (n) { const g = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .38, W / 2, H / 2, Math.max(W, H) * .72); g.addColorStop(0, C[3] + "00"); g.addColorStop(1, n > 1 ? "#FF1E1E" : "#FF7A1A"); cx.save(); cx.globalAlpha = glow * .9; cx.fillStyle = g; cx.fillRect(0, 0, W, H); cx.restore(); }
}
function paint() {
  if (!W) return; const R = G.R || (G.R = newRound("")), n = overtimeNo(R), sky = n ? Math.min(6, 3 + n) : quarterOf4(R) - 1;
  cx.save(); if (G.shake && !calm.matches) cx.translate(Math.sin(G.shake * 30) * 7 * G.shake, 0); if (n > 1 && G.on && !G.paused && !calm.matches) { const j = Math.min(3, n - 1) * .8; cx.translate(Math.sin(R.t * .9) * j, Math.cos(R.t * 1.3) * j); } drawScene(R, n, sky); lights(R, n, SKY[sky]); cx.drawImage(scene.front, -4, 0, W + 8, H);
  const r = Math.max(22, Math.min(30, W * .062)) * 2.4, put = (im, x, y, w, h, a) => { if (!im.ready) return; cx.save(); cx.translate(x, y); cx.rotate(a || 0); cx.drawImage(im, -w / 2, -h / 2, w, h); cx.restore(); };
  const fall = (i, Y) => { const q = placeOf(i, R.t); put(SPR[i.k], q.x * W, Y(q.y), r, r, calm.matches ? 0 : i.k === "whistle" || i.k === "ice" ? swing(R.t / 30) * .35 : (i.spin || 0) + i.a * (R.t - i.t0) / 60); };
  // The ball drops through the rim, and the net is drawn in front.
  const w = W * HOOP.half * 2 / 108 * 180, x = R.x * W, y = H - w * .5 + w * .1; line = y - w * .5 + w * .455, Y = v => v * line / HOOP.line, a = calm.matches ? 0 : Math.max(-.07, Math.min(.07, (G.want - R.x) * .4)) + (G.clank ? Math.sin(G.clank * 25) * .06 * G.clank : 0);
  put(SPR.back, x, y, w, w, a); for (const i of R.items) if (placeOf(i, R.t).u < 1.02) fall(i, Y); for (const s of G.swish) put(SPR[s.k], x + s.d * W * (1 - s.t) * .6, line + s.t * w * .5, r * (1 - s.t * .25), r * (1 - s.t * .25)); put(SPR.rim, x, y, w, w, a); if (R.cold) { cx.save(); cx.globalAlpha = .55; cx.fillStyle = "#BFEFFF"; cx.strokeStyle = "#fff"; cx.lineWidth = 4; cx.beginPath(); cx.roundRect(x - w * .4, y - w * .48, w * .8, w * .9, 14); cx.fill(); cx.stroke(); cx.restore(); } for (const i of R.items) if (placeOf(i, R.t).u >= 1.02) fall(i, Y);
  cx.textAlign = "center"; cx.lineJoin = "round"; const word = (t, x, y, size, fill) => { cx.font = `${size}px 'Titan One',sans-serif`; cx.lineWidth = size * .27; cx.strokeStyle = INK; cx.fillStyle = fill; cx.strokeText(t, x, y); cx.fillText(t, x, y); };
  const fit = (t, x, size) => { cx.font = `${size}px 'Titan One',sans-serif`; const half = cx.measureText(t).width / 2 + 8; return Math.max(half, Math.min(W - half, x)); }; // keeps words inside the court
  for (const p of G.pops) if (p.run) word(p.t, Math.max(W * .32, Math.min(W * .68, p.x * W)), line - 84 - (1.3 - p.l) * 30, Math.min(34, W * .082), "#FFB515"); else word(p.t, fit(p.t, p.x * W, p.small ? 18 : 28), line - 30 - (.8 - p.l) * 46, p.small ? 18 : p.clean ? 28 : 25, p.bad ? "#FF8A7A" : p.clean ? "#FFFFFF" : "#FFE27A");
  if (G.turn) { word(G.shout[0], W / 2, H * .36, Math.min(62, W * .1), "#FEFFEF"); word(G.shout[1], W / 2, H * .36 + 42, Math.min(30, W * .082), "#FFE27A"); }
  if (G.count > 0) word(String(Math.ceil(G.count / .7)), W / 2, H * .46, 96, "#FEFFEF"); cx.restore();
}
/* Touch screens get a bar under the court. The hoop goes wherever the thumb is on it, by sliding or tapping. Dragging on the court still works. */
const touch = () => document.body.classList.contains("touch"); document.body.classList.toggle("touch", matchMedia("(pointer:coarse)").matches);
const rail = $("rail"), grip = e => { if (G.on && !G.paused && G.held === e.pointerId) { const r = rail.getBoundingClientRect(); G.want = Math.max(.04, Math.min(.96, (e.clientX - r.left - 4) / (r.width - 8))); } };
rail.addEventListener("pointerdown", e => { G.held = e.pointerId; rail.classList.add("held"); try { rail.setPointerCapture(e.pointerId); } catch {} grip(e); }); rail.addEventListener("pointermove", grip);
for (const k of ["pointerup", "pointercancel"]) rail.addEventListener(k, e => { if (G.held === e.pointerId) { G.held = null; G.lift = performance.now(); rail.classList.remove("held"); } });
$("nav").addEventListener("click", e => { if (G.on && (G.held != null || performance.now() - (G.lift || -1e4) < 700)) { e.preventDefault(); e.stopPropagation(); } }, true); // a thumb that slips onto the menu doesn't end the round
const aim = e => { if (!G.on || G.paused || G.held != null) return; const r = cv.getBoundingClientRect(); G.want = (e.clientX - r.left) / r.width; };
$("court").addEventListener("pointermove", aim); $("court").addEventListener("pointerdown", aim);
addEventListener("keydown", e => { if (!G.on) return; if (/^Arrow(Left|Right)$/.test(e.key)) { G.keys[e.key] = 1; e.preventDefault(); } else if (!e.repeat && /^(p|Escape)$/i.test(e.key)) G.paused ? resumeRound() : pauseRound(); }); addEventListener("keyup", e => { delete G.keys[e.key]; });
document.addEventListener("visibilitychange", () => { G.keys = {}; if (document.hidden) { if (G.on) pauseRound(); } else if (!G.on) { if (link) load(); else if (sync()) draw(); } });
addEventListener("pagehide", () => { if (G.on && !guest()) { if (link) pend({ seed: G.seed, moves: packMoves(G.M, G.R.t) }); else { endRound(S, G.R.score); save(); } G.on = false; } });

/* ---------- Sharing a score or a card. The server makes the link and draws the picture, so both show what really happened. ---------- */
const canShare = () => CONFIG.ACCOUNTS && link !== "wait" && link !== "off", shareScore = D => D && D.score && canShare() && (!guest() || /^g\./.test(G.seed)) ? `<button class="btn small plain" type="button" data-share="score">Share</button>` : "";
let sharing = false;
async function share(what, foil) {
  if (sharing) return; sharing = true; document.body.classList.add("busy"); let b = { error: "busy" }; const D = G.done;
  try {
    if (guest()) { try { const r = await fetch("/api/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ guest: { seed: G.seed, moves: packMoves(G.M, G.R.t) } }), signal: AbortSignal.timeout(15000) }); b = await r.json(); } catch {} }
    else { if (what === "score") await sendRound(); if (what !== "score" || !waiting) b = await ask("share", what === "score" ? { kind: "score" } : { kind: "card", item: what, foil: !!foil }); }
  } finally { sharing = false; document.body.classList.remove("busy"); }
  if (!b.code) return toast(b.error === "round" ? "That round can't be shared any more. Play another one." : b.error === "slow" ? "That's a lot of tries. Wait a minute, then try again." : "Can't make a link right now. Try again in a moment.");
  if (G.on) return; const me = guest() ? "" : nick, url = `${location.origin}/s/${b.code}`, pic = `/s/${b.code}.png`, text = what === "score" ? `I scored ${num(D.score)} on ${CONFIG.GAME}.` : `I ${isSecret(what) ? "earned" : "pulled"} ${cityOf(what)} in ${CONFIG.GAME_NAME}.`, post = "https://x.com/intent/post?" + new URLSearchParams({ text, url });
  const o = modal(`<div class="mcard share"><div class="panel"><h2>${what === "score" ? "Share your score" : "Share your card"}</h2><div class="pic" aria-busy="true"><img src="${pic}" width="1200" height="600" alt="${esc(text)} The picture people see with your link."></div><div class="row"><a class="btn small" href="${esc(post)}" target="_blank" rel="noopener">Post on X</a>${navigator.share ? `<button class="btn small plain" type="button" id="sendit">Send</button>` : ""}<a class="btn small plain" href="${pic}" download="${what === "score" ? "shot-clock" : "playbook"}-${b.code}.png">Save picture</a><button class="btn small plain" type="button" id="copyit">Copy link</button></div><p class="note" id="shared" role="status"></p><p class="note">${me ? `The link shows your leaderboard name, ${esc(me)}, and nothing else about you.` : "The link doesn't show who you are."}</p>${guest() ? "" : `<p class="note"><b>Bring a friend:</b> when someone new opens their first pack from your link, you both get a bonus pack, once a week.</p>`}<div class="row"><button class="textbtn" type="button" data-close>Close</button></div></div></div>`);
  const im = o.querySelector(".pic img"), done = () => im.parentNode.removeAttribute("aria-busy"); im.onload = done; im.onerror = () => { done(); im.parentNode.hidden = true; };
  if ($("sendit")) $("sendit").onclick = () => navigator.share({ title: CONFIG.GAME_NAME, text, url }).catch(() => {});
  $("copyit").onclick = async () => { try { await navigator.clipboard.writeText(url); $("shared").textContent = "Link copied."; } catch { $("shared").textContent = url; } };
}

/* ---------- Moving around ---------- */
const VIEWS = ["packs", "binder", "play", "swap"]; let view = "packs";
function draw() { document.body.dataset.link = link; if (link === "wait" || link === "off") { $("v-wait").hidden = false; $("nav").innerHTML = ""; for (const v of VIEWS) $("v-" + v).hidden = true; $("wtext").textContent = link === "wait" ? "Getting your binder" : "Can't reach your binder right now"; $("wagain").hidden = link === "wait"; return; } $("v-wait").hidden = true; drawTop(); document.body.dataset.view = view; for (const v of VIEWS) $("v-" + v).hidden = v !== view; ({ packs: drawPacks, binder: drawBinder, play: drawPlay, swap: drawSwap })[view](); }
function route() { const h = location.hash.slice(1); if (G.on) endPlay(); view = VIEWS.includes(h) ? h : "packs"; shelfAt = -1; G.done = null; draw(); if (view === "play") loadBoard(); }
function goTo(v) { if (location.hash.slice(1) === v || (v === "packs" && !location.hash)) { route(); } else location.hash = v; scrollTo(0, 0); }
/* High scores started over on CONFIG.SCORES_FROM. Accounts were cleared on the server; this clears the one a guest's own browser keeps. */
function topFrom() { const from = CONFIG.SCORES_FROM; if (S.scoresFrom === from || today() < from) return; let g = null; try { g = JSON.parse(localStorage.getItem(GUEST)); } catch {} S.scoresFrom = from; S.stats.best = g && g.day >= from ? g.score : 0; for (const d in S.week.days) if (d < from) delete S.week.days[d]; if (S.today.d < from) S.today.round.best = 0; save(); }
function sync() { if (link) { if (link === "on" && today() !== S.today.d) load(); return false; } topFrom(); const r = rollTo(S, today()); if (r.changed) save(); settleHere(); if (r.newSeason) toast(`Season ${seasonInfo(S.cur.season).no} has started. Your last binder is on the shelf.`); return r.changed; }
addEventListener("hashchange", route);
document.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.go) goTo(d.go); else if (d.open) runPack(d.open); else if (b.id === "bigpack") { const k = packsReady(S)[0]; k && runPack(k); }
  else if (d.shelf) { shelfAt = +d.shelf; drawBinder(); scrollTo(0, 0); } else if (d.card) showCard(d.card); else if (d.swap) runExchange(d.swap); else if (d.round) startPlay(); else if (d.share) share(d.share, d.foil);
  else if (b.id === "leave") leave(); else if (b.id === "renick") setName(); else if (b.id === "namehere") { naming = true; typed = nameSaid = ""; goTo("play"); setTimeout(() => { $("nameto")?.focus({ preventScroll: true }); $("nameform")?.scrollIntoView({ block: "center" }); }, 80); } else if (b.id === "rename" || b.id === "noname") { naming = b.id === "rename"; typed = nameSaid = ""; drawBoard(); $(naming ? "nameto" : "rename")?.focus({ preventScroll: true }); } else if (b.id === "wagain") { link = "wait"; draw(); load(); }
  else if (b.id === "pause") pauseRound(); else if (b.id === "resume") resumeRound(); else if (b.id === "again") restartRound();
  else if (b.id === "snd" || b.id === "mute") { sound = !sound; S.sound = sound; save(); try { localStorage.setItem("tome_pack_sound", sound ? "1" : "0"); } catch {} drawTop(); beep(TUNE.uncommon); }
  /* TEST TOOLS START */
  else if (d.t) { if (d.t === "sub") S.subscriber = !S.subscriber; if (d.t === "day") { S.offset++; }
    if (d.t === "week") { let got = 0; for (let i = 0; i < 7; i++) { endRound(S, 40 + Math.floor(Math.random() * 120)); for (const k of ["daily", "subscriber", "hoop", "held", "held", "held", "held", "rarePack", "legendPack", "tale"]) if (openPack(S, k)) got++; S.offset++; sync(); } save(); sync(); draw(); weekNews(); return toast(`Opened ${got} packs over 7 days`); }
    if (d.t === "season") S.offset += daysBetween(S.today.d, seasonEnd(S.cur.season)) + 1;
    if (d.t === "reset") { if (b.textContent !== "Tap again to erase") { b.textContent = "Tap again to erase"; return; } S = freshState(dayKey(Date.now())); toast("Back to an empty binder"); }
    save(); sync(); draw(); weekNews(); if (d.t === "day") toast("It's now " + S.today.d); }
  /* TEST TOOLS END */
});
setInterval(() => { if ($("over").firstChild || G.on) return; if (sync()) draw(); else if (view === "packs") document.querySelectorAll(".pslot.done span:first-of-type").forEach(x => { if (/^Next/.test(x.textContent)) x.textContent = "Next one in " + untilNext(); }); }, 30000);
window.__R = () => G.R; // for the tests; the server replays every counted round, so this can't add points
$("logo").src = LOGO; $("home").href = CONFIG.HOME_URL; if (!CONFIG.ACCOUNTS) { $("home").target = "_blank"; $("home").rel = "noopener"; } sync(); save(); route(); if (link) load(); else { loadBoard(); weekNews(); }
}
