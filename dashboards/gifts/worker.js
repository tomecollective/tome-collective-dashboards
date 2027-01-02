// tome-gifts: one-claim pages for the Tome Sports Issue 100 countdown gifts.
//
// NBA Top Shot dropped gift links, so each hidden Moment now links here instead.
// The first subscriber to submit a Top Shot username claims that Moment; everyone
// after sees "already claimed". David is told who claimed (Discord, plus the
// /admin page and the gift_claims table in D1) and gifts the Moment by hand.
//
// Routes
//   GET  /g/<slug>?sid=<sub_id>   claim page (the email link fills sid with {{api_subscription_id}})
//   POST /g/<slug>                claim (username, username2, sid)
//   GET  /admin?token=...         every Moment: link, status, username, time; Mark gifted / Reopen
//   POST /admin/action            token, moment, action = gifted | ungifted | reopen
//   GET  /admin/claims.json?token=...
//   GET  /health                  {ok, configured} (no claim data)
//
// Only the Top Shot username is collected. No address, no ID number, no email.
// Subscriber check: the sid must be an active subscription on the Beehiiv
// publication (any tier, free included). The first claim wins atomically: D1
// enforces it with a primary key on moment_id, and the per-reader limit with a
// primary key on (scope, who), both inside one batch (a transaction).
//
// Secrets (wrangler secret put):
//   BEEHIIV_API_KEY            read-only use: GET one subscription
//   GIFTS_LINK_SECRET          random; makes the unguessable token in each claim link
//   GIFTS_ADMIN_TOKEN          random; opens /admin
//   GIFTS_DISCORD_WEBHOOK_URL  optional; a private Discord channel for claim alerts
//   GIFT_LABELS                optional JSON {"91-A":"Breanna Stewart", ...}; shown to the
//                              claimer after they claim, and in alerts and /admin
// Vars (wrangler.toml): BEEHIIV_PUBLICATION_ID, LIMIT_SCOPE (issue | run | none),
//   SUBSCRIBE_URL, GIFTS_CLOSE_DATE, BEEHIIV_API_BASE (tests only).

import { MOMENTS, DEFAULT_CLOSE_DATE, CARRYOVER, DAILY } from './moments.js';

const TZ = 'America/Chicago';
const SUB_ID_RE = /^sub_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME_RE = /^[A-Za-z0-9_.-]{2,32}$/;
const BY_ID = new Map(MOMENTS.map(m => [m.id, m]));

// ─── small helpers ────────────────────────────────────────────────────────────
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function normalizeSubId(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s || s.includes('{{')) return null;          // unrendered merge tag (test send, web view)
  if (!s.startsWith('sub_')) s = 'sub_' + s;
  return SUB_ID_RE.test(s) ? s : null;
}

function secretEquals(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Claim-link slug: "91-a-" + 12 hex chars of HMAC(GIFTS_LINK_SECRET, id).
// A carryover link uses the id "R-91-A", so it gets its own token.
async function slugFor(env, id) {
  return `${id.toLowerCase()}-${(await hmacHex(env.GIFTS_LINK_SECRET, `gift:${id}`)).slice(0, 12)}`;
}
const inCarryRange = m => !!m && CARRYOVER.fromIssues.includes(m.issue);
function carryIds(env) {
  const raw = String(env.GIFTS_CARRYOVER_IDS || '').trim();
  const list = raw ? raw.split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : CARRYOVER.ids;
  return new Set(list);
}
// A Moment that moves to Issue 100 if it is still open at the cutoff.
const canCarry = (env, m) => inCarryRange(m) && carryIds(env).has(m.id);
// The Issue 100 view of an earlier Moment. id stays the original (it is the claim
// row's key); linkId is what the link and its token are made from.
function carryView(m) {
  return { ...m, linkId: `R-${m.id}`, issue: CARRYOVER.issue, date: CARRYOVER.date, carry: true, fromIssue: m.issue };
}
// One of the daily Moments in the newsletter (see DAILY): same claim row, but opened by its R- link
// under a new issue and date (see DAILY in moments.js). carry marks it as a second link, so
// the closed state of the old link doesn't apply to it.
const isDaily = m => !!m && Object.hasOwn(DAILY, m.id);
function dailyView(m) {
  return { ...m, ...DAILY[m.id], linkId: `R-${m.id}`, carry: true, daily: true, fromIssue: m.issue };
}
async function momentForSlug(env, slug) {
  const s = String(slug || '').toLowerCase();
  const dash = s.lastIndexOf('-');
  if (dash < 1) return null;
  const idPart = s.slice(0, dash).toUpperCase();
  if (idPart.startsWith('R-')) {
    const base = BY_ID.get(idPart.slice(2));
    if (!isDaily(base) && !canCarry(env, base)) return null;
    if (!secretEquals(await slugFor(env, idPart), s)) return null;
    return isDaily(base) ? dailyView(base) : carryView(base);
  }
  const m = BY_ID.get(idPart);
  if (!m) return null;
  return secretEquals(await slugFor(env, m.id), s) ? m : null;
}
function carryCutoff(env) {
  const t = Date.parse(String(env.GIFTS_CARRYOVER_CUTOFF || CARRYOVER.cutoff));
  return Number.isFinite(t) ? t : Date.parse(CARRYOVER.cutoff);
}
// True when an earlier Moment's own link has closed because it moved to Issue 100.
function movedAway(env, m, now) { return !m.carry && canCarry(env, m) && now >= carryCutoff(env); }
// Open at the cutoff but not one of the Moments that move: its link closes and it is kept for later.
function heldBack(env, m, now) { return !m.carry && inCarryRange(m) && !canCarry(env, m) && now >= carryCutoff(env); }

// Midnight Central on a YYYY-MM-DD date. Dec/Jan are CST (UTC-6).
function centralMidnightUtc(date) { return Date.parse(`${date}T06:00:00Z`); }
function opensAt(m) { return m.date ? centralMidnightUtc(m.date) : 0; }
function closesAt(env) {
  const d = String(env.GIFTS_CLOSE_DATE || DEFAULT_CLOSE_DATE);
  return centralMidnightUtc(d) + 86400000 - 1;
}
function fmtCentral(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) + ' CT';
}
function fmtDay(date) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long',
    day: 'numeric' }).format(new Date(`${date}T12:00:00Z`));
}

function labels(env) {
  try { const o = JSON.parse(String(env.GIFT_LABELS || '').trim() || '{}'); return o && typeof o === 'object' ? o : {}; }
  catch (e) { return {}; }
}
function describe(m, env, withPlayer) {
  if (m.daily) return `${m.tier}: ${m.label}`;   // named in the newsletter, so always shown
  const who = withPlayer ? labels(env)[m.id] : null;
  const tier = m.tier === 'Test' ? 'Test Moment' : `${m.tier} Moment`;
  return who ? `${tier}: ${who}` : tier;
}
// Today's date in Central time, YYYY-MM-DD.
const centralDate = now => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(now));
// Daily Moments share one limit per Central calendar day, whatever issue they came from,
// so a link that stays open is fair game again the next day. The Issue 91 to 100 links
// still count per issue.
function limitScope(env, m, now = Date.now()) {
  const mode = String(env.LIMIT_SCOPE || 'issue').toLowerCase();
  if (m.id === 'TEST' || mode === 'none') return null;
  if (mode === 'run') return 'run';
  return m.daily ? `day:${centralDate(now)}` : `issue:${m.issue}`;
}
function limitSentence(env, m) {
  const scope = limitScope(env, m);
  if (!scope) return '';
  if (scope === 'run') return 'Each reader can claim one Moment during the countdown.';
  return m.daily
    ? 'Each reader can claim one Moment per day.'
    : `Each reader can claim one Moment from Issue ${m.issue}.`;
}

// ─── Beehiiv subscriber check ────────────────────────────────────────────────
// Returns 'active' | 'inactive' | 'unknown' | 'error'.
async function subscriberStatus(env, subId) {
  if (!subId) return 'unknown';
  const base = env.BEEHIIV_API_BASE || 'https://api.beehiiv.com/v2';
  const url = `${base}/publications/${encodeURIComponent(env.BEEHIIV_PUBLICATION_ID)}` +
    `/subscriptions/${encodeURIComponent(subId)}`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${env.BEEHIIV_API_KEY}`, Accept: 'application/json' } });
    if (res.status === 404) return 'unknown';
    if (!res.ok) { console.error('beehiiv', res.status); return 'error'; }
    const body = await res.json();
    return String(body && body.data && body.data.status || '').toLowerCase() === 'active' ? 'active' : 'inactive';
  } catch (e) {
    console.error('beehiiv fetch failed', e && e.message);
    return 'error';
  }
}

// ─── D1 ───────────────────────────────────────────────────────────────────────
async function getClaim(env, id) {
  return env.GIFTS_DB.prepare('SELECT * FROM gift_claims WHERE moment_id = ?').bind(id).first();
}
async function readerUsedLimit(env, scope, subId, uname) {
  if (!scope) return null;
  const row = await env.GIFTS_DB.prepare(
    'SELECT moment_id FROM gift_claim_limits WHERE scope = ? AND who IN (?, ?) LIMIT 1')
    .bind(scope, subId, `u:${uname.toLowerCase()}`).first();
  return row ? row.moment_id : null;
}
async function logAction(env, momentId, action, detail) {
  try {
    await env.GIFTS_DB.prepare('INSERT INTO gift_claim_log (at, moment_id, action, detail) VALUES (?, ?, ?, ?)')
      .bind(new Date().toISOString(), momentId, action, detail || null).run();
  } catch (e) { console.error('log failed', e && e.message); }
}

// ─── notification ─────────────────────────────────────────────────────────────
async function notify(env, m, claim, origin) {
  if (!env.GIFTS_DISCORD_WEBHOOK_URL) return false;
  const uname = claim.username.replace(/([_*~`|\\])/g, '\\$1');
  const content = [
    `🎁 **${m.id === 'TEST' ? 'Test link' : `Issue ${m.issue} · ${m.id}${m.daily ? ' (Fast Break section)' : m.carry ? ` (moved from Issue ${m.fromIssue})` : ''}`}** (${describe(m, env, true)}) was claimed by **${uname}** at ${fmtCentral(claim.claimed_at)}.`,
    `Gift it on Top Shot to that username, then mark it gifted on the claims page: ${origin}/admin`,
  ].join('\n');
  try {
    const res = await fetch(env.GIFTS_DISCORD_WEBHOOK_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    });
    if (!res.ok) { console.error('discord', res.status); return false; }
    await env.GIFTS_DB.prepare('UPDATE gift_claims SET notified = 1 WHERE moment_id = ?').bind(m.id).run();
    return true;
  } catch (e) { console.error('discord failed', e && e.message); return false; }
}

// ─── pages ────────────────────────────────────────────────────────────────────
const CSS = `
:root{--ink:#16201b;--muted:#5b6660;--line:#d9dfdb;--green:#0D7959;--bg:#f6f7f5}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 Helvetica,Arial,sans-serif}
main{max-width:520px;margin:0 auto;padding:40px 20px}
.card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:28px}
.kicker{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--green);font-weight:700;margin:0 0 6px}
h1{font-family:Georgia,'EB Garamond',serif;font-size:28px;line-height:1.2;margin:0 0 12px}
p{margin:0 0 14px}.muted{color:var(--muted);font-size:14px}
label{display:block;font-weight:700;font-size:14px;margin:14px 0 6px}
input[type=text]{width:100%;padding:12px;border:1px solid var(--line);border-radius:6px;font-size:16px}
button{margin-top:18px;width:100%;padding:13px;border:0;border-radius:6px;background:var(--green);color:#fff;font-size:16px;font-weight:700;cursor:pointer}
.err{background:#fdecea;border:1px solid #f3c4bf;color:#8a2219;padding:10px 12px;border-radius:6px;font-size:14px;margin:0 0 14px}
a{color:var(--green)}footer{margin-top:18px;font-size:12px;color:var(--muted);text-align:center}
table{border-collapse:collapse;width:100%;font-size:13px;background:#fff}
th,td{border-bottom:1px solid var(--line);padding:7px 6px;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
td form{display:inline}td button{margin:0;width:auto;padding:5px 9px;font-size:12px}
td button.alt{background:#fff;color:var(--ink);border:1px solid var(--line)}
code{font-size:11px;word-break:break-all}.pill{font-size:11px;font-weight:700;padding:2px 7px;border-radius:9px;background:#eef2ef}
.pill.claimed{background:#fff4d6}.pill.gifted{background:#dff3ea}`;

function page(title, inner, status = 200, extraHeaders = {}) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${esc(title)} · Tome Collective</title><style>${CSS}</style></head>
<body><main>${inner}<footer>Tome Collective · A free thank-you gift for Tome Sports readers. No purchase needed.
The gifts have nothing to do with our leans or results.</footer></main></body></html>`;
  return new Response(html, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex', ...extraHeaders } });
}
function messageCard(kicker, heading, body, status = 200) {
  return page(heading, `<div class="card"><p class="kicker">${esc(kicker)}</p><h1>${esc(heading)}</h1>${body}</div>`, status);
}
const issueKicker = m => m.id === 'TEST' ? 'Test link' : `Tome Sports · Issue ${m.issue}`;

function subscribeLine(env) {
  const url = env.SUBSCRIBE_URL || 'https://read.tomecollective.com/subscribe';
  return `<p class="muted">Not a subscriber yet? Tome Sports is free: <a href="${esc(url)}">subscribe here</a>.</p>`;
}

function claimForm(m, env, slug, sid, error, uname = '') {
  const limit = limitSentence(env, m);
  return page('Claim a Top Shot Moment', `<div class="card">
<p class="kicker">${esc(issueKicker(m))}</p>
<h1>${m.daily ? esc(describe(m, env, false)) : `You found a ${esc(describe(m, env, false))}`}</h1>
<p>Enter your NBA Top Shot username and it's yours. Witty sends the Moment to that username on Top Shot by hand.</p>
${error ? `<p class="err">${esc(error)}</p>` : ''}
<form method="post" action="/g/${esc(slug)}">
<input type="hidden" name="sid" value="${esc(sid)}">
<label for="u">Top Shot username</label>
<input id="u" type="text" name="username" value="${esc(uname)}" autocomplete="off" autocapitalize="off" spellcheck="false" required maxlength="32">
<label for="u2">Type it again</label>
<input id="u2" type="text" name="username2" autocomplete="off" autocapitalize="off" spellcheck="false" required maxlength="32">
<button type="submit">Claim this Moment</button>
</form>
<p class="muted" style="margin-top:14px">Check the spelling: the Moment goes to exactly this username. You can find it on your Top Shot profile. ${esc(limit)}</p>
</div>`);
}

// ─── claim handlers ──────────────────────────────────────────────────────────
async function gate(env, m, sid, now) {
  if (now < opensAt(m))
    return messageCard(issueKicker(m), 'Not open yet',
      `<p>${m.daily ? esc(describe(m, env, false)) : 'This Moment'} opens with Issue ${m.issue} on ${esc(fmtDay(m.date))}.</p>`, 403);
  if (now > closesAt(env))
    return messageCard(issueKicker(m), 'The gift run has ended',
      '<p>Thank you for reading Tome Sports.</p>', 410);
  const claim = await getClaim(env, m.id);
  if (claim)
    return messageCard(issueKicker(m), 'Already claimed',
      `<p>Another reader claimed ${m.daily ? '' : 'this '}${esc(describe(m, env, false))} at ${esc(fmtCentral(claim.claimed_at))}.</p>` +
      (m.issue && m.issue < 100 && now < carryCutoff(env) ? '<p>More Moments are hidden in the issues ahead, in new spots each day.</p>' : ''), 409);
  if (heldBack(env, m, now))
    return messageCard(issueKicker(m), 'This link has closed',
      `<p>This ${esc(describe(m, env, false))} from Issue ${m.issue} wasn't claimed before its link closed on ${esc(fmtDay(String(env.GIFTS_CARRYOVER_CUTOFF || CARRYOVER.cutoff).slice(0, 10)))}. Thank you for reading Tome Sports.</p>`, 410);
  if (movedAway(env, m, now))
    return messageCard(issueKicker(m), 'This Moment moved to Issue 100',
      `<p>Nobody claimed this ${esc(describe(m, env, false))} from Issue ${m.issue}, so it has a new hiding spot in Issue ${CARRYOVER.issue} on ${esc(fmtDay(CARRYOVER.date))}. This link no longer works. Look for it in that issue.</p>`, 410);
  const subId = normalizeSubId(sid);
  if (!subId)
    return messageCard(issueKicker(m), 'Open this from your email',
      '<p>Gifts are for Tome Sports subscribers. Open this link from your Tome Sports email so we know it\'s you.</p>' + subscribeLine(env), 403);
  const status = await subscriberStatus(env, subId);
  if (status === 'error')
    return messageCard(issueKicker(m), 'Try again in a minute',
      '<p>We couldn\'t check your subscription just now. Nothing was claimed. Please reload this page in a minute.</p>', 503);
  if (status !== 'active')
    return messageCard(issueKicker(m), 'Subscribers only',
      '<p>This link only works for an active Tome Sports subscription. Open it from your own Tome Sports email.</p>' + subscribeLine(env), 403);
  return { subId };
}

async function handleClaimGet(request, env, slug, url) {
  const m = await momentForSlug(env, slug);
  if (!m) return messageCard('Tome Collective', 'Link not found', '<p>We don\'t recognize this gift link. Check that the whole link was copied.</p>', 404);
  const sid = url.searchParams.get('sid') || '';
  const g = await gate(env, m, sid, Date.now());
  if (g instanceof Response) return g;
  return claimForm(m, env, slug, g.subId, null);
}

async function handleClaimPost(request, env, ctx, slug, url) {
  const m = await momentForSlug(env, slug);
  if (!m) return messageCard('Tome Collective', 'Link not found', '<p>We don\'t recognize this gift link.</p>', 404);
  let form;
  try { form = await request.formData(); } catch (e) { return messageCard(issueKicker(m), 'Something went wrong', '<p>Please go back and try again.</p>', 400); }
  const sid = String(form.get('sid') || '');
  const g = await gate(env, m, sid, Date.now());
  if (g instanceof Response) return g;
  const uname = String(form.get('username') || '').trim().replace(/^@/, '');
  const uname2 = String(form.get('username2') || '').trim().replace(/^@/, '');
  if (!USERNAME_RE.test(uname))
    return claimForm(m, env, slug, g.subId, 'That doesn\'t look like a Top Shot username. Use letters, numbers, dots, dashes or underscores.', uname);
  if (uname.toLowerCase() !== uname2.toLowerCase())
    return claimForm(m, env, slug, g.subId, 'The two usernames don\'t match. Please type it again.', uname);

  const scope = limitScope(env, m);
  const used = await readerUsedLimit(env, scope, g.subId, uname);
  if (used)
    return messageCard(issueKicker(m), 'You already have one',
      `<p>${esc(limitSentence(env, m))} You claimed ${esc(DAILY[used] ? DAILY[used].label : used)} already, so this one stays open for another reader.</p>`, 409);

  const claim = { moment_id: m.id, issue: m.issue, tier: m.tier, username: uname, sub_id: g.subId, claimed_at: new Date().toISOString() };
  const stmts = [env.GIFTS_DB.prepare(
    'INSERT INTO gift_claims (moment_id, issue, tier, username, sub_id, claimed_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(claim.moment_id, claim.issue, claim.tier, claim.username, claim.sub_id, claim.claimed_at)];
  if (scope) {
    stmts.push(env.GIFTS_DB.prepare('INSERT INTO gift_claim_limits (scope, who, moment_id) VALUES (?, ?, ?)').bind(scope, g.subId, m.id));
    stmts.push(env.GIFTS_DB.prepare('INSERT INTO gift_claim_limits (scope, who, moment_id) VALUES (?, ?, ?)').bind(scope, `u:${uname.toLowerCase()}`, m.id));
  }
  try {
    await env.GIFTS_DB.batch(stmts);        // one transaction: all rows or none
  } catch (e) {
    // Lost a race: either someone claimed this Moment first, or this reader just claimed another.
    const now = await getClaim(env, m.id);
    if (now) return messageCard(issueKicker(m), 'Already claimed',
      `<p>Another reader claimed ${m.daily ? '' : 'this '}${esc(describe(m, env, false))} a moment before you.</p>`, 409);
    const usedNow = await readerUsedLimit(env, scope, g.subId, uname);
    if (usedNow) return messageCard(issueKicker(m), 'You already have one',
      `<p>${esc(limitSentence(env, m))} You claimed ${esc(DAILY[usedNow] ? DAILY[usedNow].label : usedNow)} already.</p>`, 409);
    console.error('claim insert failed', e && e.message);
    return messageCard(issueKicker(m), 'Try again in a minute', '<p>Nothing was claimed. Please go back and try again.</p>', 503);
  }
  await logAction(env, m.id, 'claimed', m.carry ? `${uname} (via Issue ${m.issue} link)` : uname);
  ctx.waitUntil(notify(env, m, claim, url.origin));
  return messageCard(issueKicker(m), 'It\'s yours',
    `<p>You claimed ${m.daily ? '' : 'the '}${esc(describe(m, env, true))}. Witty will send it on Top Shot to <strong>${esc(uname)}</strong>. Gifts go out by hand, so give it a little time to arrive.</p>` +
    '<p class="muted">Thanks for reading Tome Sports.</p>');
}

// ─── admin ────────────────────────────────────────────────────────────────────
function adminOk(env, token) { return !!env.GIFTS_ADMIN_TOKEN && secretEquals(token, env.GIFTS_ADMIN_TOKEN); }

async function adminRows(env, origin) {
  const { results } = await env.GIFTS_DB.prepare('SELECT * FROM gift_claims').all();
  const claims = new Map((results || []).map(r => [r.moment_id, r]));
  const lab = labels(env);
  const rows = [];
  const now = Date.now();
  for (const m of MOMENTS) {
    const c = claims.get(m.id) || null;
    rows.push({
      id: m.id, issue: m.issue, date: m.date, tier: m.tier, player: lab[m.id] || null,
      link: `${origin}/g/${await slugFor(env, m.id)}?sid={{api_subscription_id}}`,
      daily: isDaily(m) ? { ...DAILY[m.id], link: `${origin}/g/${await slugFor(env, `R-${m.id}`)}?sid={{api_subscription_id}}` } : null,
      issue100_link: canCarry(env, m) && !isDaily(m) ? `${origin}/g/${await slugFor(env, `R-${m.id}`)}?sid={{api_subscription_id}}` : null,
      claimed_in_issue: c ? c.issue : null,
      status: c ? (c.gifted_at ? 'gifted' : 'claimed') : (isDaily(m) && now >= opensAt(DAILY[m.id]) ? 'open' : movedAway(env, m, now) ? 'moved' : heldBack(env, m, now) ? 'held' : 'open'),
      username: c ? c.username : null, sub_id: c ? c.sub_id : null,
      claimed_at: c ? c.claimed_at : null, gifted_at: c ? c.gifted_at : null, notified: c ? !!c.notified : null,
    });
  }
  return rows;
}

async function handleAdmin(request, env, url) {
  const token = url.searchParams.get('token') || '';
  if (!adminOk(env, token)) return messageCard('Tome Collective', 'Not found', '', 404);
  const rows = await adminRows(env, url.origin);
  const claimed = rows.filter(r => (r.status === 'claimed' || r.status === 'gifted') && r.id !== 'TEST').length;
  const total = rows.filter(r => r.id !== 'TEST').length;
  const toGift = rows.filter(r => r.status === 'claimed' && r.id !== 'TEST').length;
  const btn = (r, action, label, alt) => `<form method="post" action="/admin/action">
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="moment" value="${esc(r.id)}">
<input type="hidden" name="action" value="${action}"><button class="${alt ? 'alt' : ''}" type="submit"
${action === 'reopen' ? `onclick="return confirm('Reopen ${esc(r.id)}? The claim is removed and the link works again.')"` : ''}>${label}</button></form>`;
  const tr = rows.map(r => `<tr>
<td><strong>${esc(r.id)}</strong><br><span class="muted">${r.date ? esc(r.date.slice(5)) : 'any time'}</span></td>
<td>${esc(r.tier)}${r.player ? `<br>${esc(r.player)}` : ''}</td>
<td><span class="pill ${r.status}">${r.status}</span>${r.claimed_at ? `<br>${esc(fmtCentral(r.claimed_at))}` : ''}${r.notified === false ? '<br><span class="muted">no alert sent</span>' : ''}</td>
<td>${r.username ? `<strong>${esc(r.username)}</strong><br><span class="muted">${esc(r.sub_id)}</span>` : ''}</td>
<td>${r.status === 'claimed' ? btn(r, 'gifted', 'Mark gifted') : ''}${r.status === 'gifted' ? btn(r, 'ungifted', 'Undo gifted', true) : ''}
${(r.status === 'claimed' || r.status === 'gifted') ? ' ' + btn(r, 'reopen', 'Reopen', true) : ''}</td>
<td><code>${esc(r.link)}</code>${r.issue100_link ? `<br><span class="muted">Issue ${CARRYOVER.issue} link (one of the Moments that move):</span><br><code>${esc(r.issue100_link)}</code>` : ''}${r.daily ? `<br><span class="muted">Issue ${r.daily.issue} link, opens ${esc(r.daily.date.slice(5))} (${esc(r.daily.label)}). The link above stays closed:</span><br><code>${esc(r.daily.link)}</code>` : ''}</td></tr>`).join('');
  const carryList = rows.filter(r => r.issue100_link).map(r =>
    `${r.id} | ${r.status} | ${r.issue100_link}`).join('\n');
  return page('Gift claims', `<p class="kicker">Issue 100 countdown</p><h1>Gift claims</h1>
<p>${claimed} of ${total} claimed · ${toGift} waiting for you to gift. The sub id lets you find a reader in Beehiiv if a username doesn't work.</p>
<p class="muted">Each link already ends in Beehiiv's {{api_subscription_id}} merge tag, so paste it as is as the link on the matching gift line in the email-only block. TEST is always open: try it from a test email, then Reopen it.</p>
<div style="overflow-x:auto"><table><tr><th>Moment</th><th>Tier</th><th>Status</th><th>Claimed by</th><th></th><th>Email link</th></tr>${tr}</table></div>
<h2 style="font-family:Georgia,serif;margin-top:28px">Issue ${CARRYOVER.issue} carryover links</h2>
<p class="muted">Any Moment from Issues ${CARRYOVER.fromIssues[0]} to ${CARRYOVER.fromIssues[CARRYOVER.fromIssues.length - 1]} on the move list (${esc([...carryIds(env)].join(', '))}) and still open at ${esc(fmtCentral(new Date(carryCutoff(env)).toISOString()))} moves to Issue ${CARRYOVER.issue}; the rest are held, unclaimed, for later. Old links close then, and the link below opens with Issue ${CARRYOVER.issue}. Both share one claim, so a Moment can't be claimed twice. Copy this whole box into the chat once.</p>
<textarea readonly style="width:100%;height:220px;font:11px monospace">${esc(carryList)}</textarea>`, 200);
}

async function handleAdminAction(request, env, url) {
  const form = await request.formData();
  const token = String(form.get('token') || '');
  if (!adminOk(env, token)) return messageCard('Tome Collective', 'Not found', '', 404);
  const id = String(form.get('moment') || '');
  const action = String(form.get('action') || '');
  if (!BY_ID.has(id)) return messageCard('Tome Collective', 'Unknown Moment', '', 400);
  if (action === 'gifted')
    await env.GIFTS_DB.prepare('UPDATE gift_claims SET gifted_at = ? WHERE moment_id = ?').bind(new Date().toISOString(), id).run();
  else if (action === 'ungifted')
    await env.GIFTS_DB.prepare('UPDATE gift_claims SET gifted_at = NULL WHERE moment_id = ?').bind(id).run();
  else if (action === 'reopen') {
    const c = await getClaim(env, id);
    await env.GIFTS_DB.batch([
      env.GIFTS_DB.prepare('DELETE FROM gift_claims WHERE moment_id = ?').bind(id),
      env.GIFTS_DB.prepare('DELETE FROM gift_claim_limits WHERE moment_id = ?').bind(id),
    ]);
    if (c) await logAction(env, id, 'reopened', c.username);
  } else return messageCard('Tome Collective', 'Unknown action', '', 400);
  if (action !== 'reopen') await logAction(env, id, action, null);
  return new Response(null, { status: 303, headers: { Location: `/admin?token=${encodeURIComponent(token)}`, 'Referrer-Policy': 'no-referrer' } });
}

function configured(env) {
  return { db: !!env.GIFTS_DB, beehiiv: !!(env.BEEHIIV_API_KEY && env.BEEHIIV_PUBLICATION_ID),
    linkSecret: !!env.GIFTS_LINK_SECRET, admin: !!env.GIFTS_ADMIN_TOKEN,
    discord: !!env.GIFTS_DISCORD_WEBHOOK_URL, labels: Object.keys(labels(env)).length };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    if (path === '/health') {
      const c = configured(env);
      return new Response(JSON.stringify({ ok: c.db && c.beehiiv && c.linkSecret && c.admin, configured: c }),
        { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (env.PUBLIC_RATE_LIMITER) {
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const { success } = await env.PUBLIC_RATE_LIMITER.limit({ key: ip });
      if (!success) return messageCard('Tome Collective', 'Slow down a little', '<p>Too many requests. Try again in a minute.</p>', 429);
    }
    const c = configured(env);
    if (!c.db || !c.linkSecret || !c.beehiiv)
      return messageCard('Tome Collective', 'Gifts are not set up yet', '<p>Please check back soon.</p>', 503);
    try {
      const gm = path.match(/^\/g\/([a-z0-9-]{4,40})$/i);
      if (gm && request.method === 'GET') return await handleClaimGet(request, env, gm[1], url);
      if (gm && request.method === 'POST') return await handleClaimPost(request, env, ctx, gm[1], url);
      if (path === '/admin' && request.method === 'GET') return await handleAdmin(request, env, url);
      if (path === '/admin/action' && request.method === 'POST') return await handleAdminAction(request, env, url);
      if (path === '/admin/claims.json' && request.method === 'GET') {
        if (!adminOk(env, url.searchParams.get('token'))) return new Response('Not found', { status: 404 });
        return new Response(JSON.stringify(await adminRows(env, url.origin), null, 2),
          { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      if (path === '/') return Response.redirect(env.SUBSCRIBE_URL || 'https://read.tomecollective.com/subscribe', 302);
      return messageCard('Tome Collective', 'Not found', '', 404);
    } catch (e) {
      console.error('unhandled', e && e.stack || e);
      return messageCard('Tome Collective', 'Something went wrong', '<p>Nothing was claimed. Please try again in a minute.</p>', 500);
    }
  },
};
