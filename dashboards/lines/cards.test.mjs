// Offline test for reading leans off the cards: `node dashboards/lines/cards.test.mjs`. No network, no Cloudflare.
// Publishes cards through a stubbed Beehiiv and reads what the hourly ingest saves.
import assert from "node:assert/strict";
const worker = (await import("./worker.js")).default;

let web = "", title = "";
globalThis.fetch = async (url) => {
  if (!String(url).includes("api.beehiiv.com")) return new Response("offline", { status: 500 });
  return new Response(JSON.stringify({ data: [{ id: "post_x", title, platform: "web", status: "confirmed", publish_date: Date.now() / 1000 - 60, content: { premium: { web }, free: { web: "<p>none</p>" } } }] }));
};
const read = async (html, league = "NBA") => {
  web = html; title = `${league} · Preview & Predictions`;
  const m = new Map();
  const LINES_KV = { get: async (k, t) => (m.has(k) ? (t === "json" ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k),
    list: async ({ prefix }) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
  await worker.scheduled({ cron: "20 * * * *" }, { LINES_KV, BEEHIIV_API_KEY: "x", BEEHIIV_PUBLICATION_ID: "x" });
  return { unparsed: JSON.parse(m.get("ingest:last")).unparsed, picks: Object.fromEntries([...m].filter(([k]) => k.startsWith("pick:")).map(([, v]) => JSON.parse(v))
    .map((p) => [`${p.away}@${p.home}`, [p.side, p.spread_home_at_pick, p.side_tier, p.total_side, p.total_at_pick, p.total_tier]])) };
};
const intel = (game, prose, row) => `<p>TOME INTEL · THE CARD · ${game} · 7:30 PM ET</p><p><strong>${prose}</strong></p><p>The line</p><p><strong>Lean</strong><strong> ${row}</strong></p>`;
const free = (game, prose, row) => `<p><strong>${prose}</strong></p><p>THE CARD · ${game}</p><p><strong>Lean</strong><strong> ${row}</strong></p>`;
const test = async (name, fn) => { await fn(); console.log("ok  ", name); };

await test("Utah's Intel card keeps its total (UTA @ NYK, Dec 23)", async () => {
  const r = await read(intel("UTA @ NYK", "Lean Utah +8.5 (Toss-up), and lean the under 221.5 (Toss-up).", "UTA +8.5 (Toss-up) · Under ↓ 221.5 (Toss-up)"));
  assert.deepEqual(r.picks, { "UTA@NYK": ["AWAY", -8.5, "COIN FLIP", "UNDER", 221.5, "COIN FLIP"] });
});
await test("a sentence that names LA by its letters doesn't hide the row, in either card layout", async () => {
  const prose = "Lean LA -4.5 (Lean), and lean the over 230.5 (Strong).", row = "LAC -4.5 (Lean) · Over ↑ 230.5 (Strong)", want = ["HOME", -4.5, "LEAN", "OVER", 230.5, "STRONG"];
  assert.deepEqual((await read(intel("GSW @ LAC", prose, row))).picks["GSW@LAC"], want);
  const r = await read(free("DAL @ SAC", "Lean Dallas -7.5 (Lean), and lean the under 228.5 (Toss-up).", "DAL -7.5 (Lean) · Under ↓ 228.5 (Toss-up)") + free("GSW @ LAC", prose, row));
  assert.deepEqual(r.picks, { "DAL@SAC": ["AWAY", 7.5, "LEAN", "UNDER", 228.5, "COIN FLIP"], "GSW@LAC": want });
});
await test("side-only and pick'em rows still read", async () => {
  assert.deepEqual((await read(intel("MIA @ BOS", "Lean Miami +6.5 (Lean).", "MIA +6.5 (Lean)"))).picks["MIA@BOS"], ["AWAY", -6.5, "LEAN", null, null, null]);
  assert.deepEqual((await read(intel("MIA @ BOS", "", "BOS PK (Strong) · Over 227.5 (Lean)"))).picks["MIA@BOS"], ["HOME", 0, "STRONG", "OVER", 227.5, "LEAN"]);
});
await test("a card whose row can't be read is reported, not half saved from its sentence", async () => {
  // Leans added after a game are printed with commas for exactly this reason (Dec 23).
  const r = await read(intel("UTA @ NYK", "Lean Utah +8.5 (Toss-up), and lean the under 221.5 (Toss-up).", "UTA +8.5, Toss-up · Under ↓ 221.5, Toss-up"));
  assert.deepEqual(r.picks, {}); assert.equal(r.unparsed, 1);
});
console.log("all passed");
