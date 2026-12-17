// Read-only test of Top Shot's public read service as the Top Shot worker's price source.
// 1) From this PC: every listed edition (about 1 page per second). 2) From a temporary
// Cloudflare preview (wrangler dev --remote, nothing deployed): 3 calls to check the
// worker's network is allowed. 3) Our editions:snapshot, compared with what Atlas returns.
import { spawn, execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { crawlListed, sleep } from "./atlas.mjs";
import { compare } from "./compare.mjs";

const workerDir = process.argv[2];
const outFile = process.argv[3];
const SPOT = ["Nikola Mirotic", "Walt Frazier", "LeBron James"];
const report = { readOnly: true, ranAt: new Date().toISOString() };

console.log("1/3 Reading every listed edition from Top Shot (about 1 page a second)...");
const t0 = Date.now();
const crawl = await crawlListed({ onPage: (p, n, t) => { if (p === 1 || p % 25 === 0) console.log(`   page ${p}: ${n} of ${t} editions`); } });
report.crawl = { pages: crawl.pages, editions: crawl.editions.length, totalCount: crawl.totalCount, dupes: crawl.dupes, seconds: Math.round((Date.now() - t0) / 1000), errors: crawl.errors };

console.log("2/3 Checking from a temporary Cloudflare preview (nothing is deployed)...");
const dev = spawn("npx --yes wrangler dev --remote --port 8799", { cwd: process.cwd(), shell: true, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
dev.stdout.on("data", (d) => (log += d));
dev.stderr.on("data", (d) => (log += d));
let up = false;
for (let i = 0; i < 60 && !up; i++) { await sleep(3000); try { up = (await fetch("http://127.0.0.1:8799/ping")).ok; } catch {} }
if (up) {
  try { report.cloudflare = await (await fetch("http://127.0.0.1:8799/probe", { signal: AbortSignal.timeout(120000) })).json(); }
  catch (e) { report.cloudflare = { error: String(e) }; }
} else report.cloudflare = { error: "preview did not start", logTail: log.slice(-1200) };
try { execSync(process.platform === "win32" ? `taskkill /pid ${dev.pid} /T /F` : `kill ${dev.pid}`, { stdio: "ignore" }); } catch {}

console.log("3/3 Comparing with our current price snapshot...");
try {
  const raw = execSync("npx wrangler kv key get editions:snapshot --namespace-id 7108bac0b9cb4495b188b93463476ec3 --remote", { cwd: workerDir, encoding: "utf8", maxBuffer: 1e9 });
  const snap = JSON.parse(raw.slice(raw.indexOf("{")));
  let ourLowAsks = null;
  try { const w = await import(pathToFileURL(join(workerDir, "worker.js")).href); ourLowAsks = w.momentLowAsks(snap, SPOT); } catch (e) { report.importError = String(e).slice(0, 200); }
  report.snapshotBuiltAt = snap.builtAt;
  report.compare = compare(crawl.editions, snap, { players: SPOT, ourLowAsks });
} catch (e) { report.compare = { error: String(e).slice(0, 400) }; }

writeFileSync(outFile, JSON.stringify(report, null, 1));
const c = report.compare || {};
const cf = (report.cloudflare.calls || []).map((x) => `${x.label} ${x.status ?? x.error}`).join(", ") || JSON.stringify(report.cloudflare).slice(0, 300);
const lines = [
  "=== Atlas price test (paste everything below) ===",
  `Crawl: ${report.crawl.editions} listed editions of ${report.crawl.totalCount}, ${report.crawl.pages} pages, ${report.crawl.seconds}s, dupes ${report.crawl.dupes}, errors ${report.crawl.errors.length}`,
  `Cloudflare preview: ${cf}`,
  `Ours: ${c.oursEditions} editions, ${c.oursWithLowAsk} with a low ask (snapshot ${report.snapshotBuiltAt})`,
  `Atlas: ${c.atlasStandard} Standard + ${c.atlasOtherParallels} other parallels; Standard matching our key ${c.standardMatchedOurKey}, not in ours ${c.standardNotInOurSnapshot}; other parallels matching our key ${c.otherParallelsMatchingOurKey}`,
  `Both priced ${c.bothPriced}: same ${c.exactSame}, within 5% ${c.within5pct}, ours higher ${c.oursHigher}, ours lower ${c.oursLower}, median ours/atlas ${c.medianOursOverAtlas}`,
  `Atlas fills our blanks ${c.atlasFillsOurNoPrice}; ours priced but Atlas has no listing ${c.oursPricedButAtlasNoListing}`,
  `Players with a price: atlas ${c.playersWithPrice?.atlas}, ours ${c.playersWithPrice?.ours}, atlas only ${c.playersWithPrice?.atlasOnly}`,
  "Spot: " + JSON.stringify(c.spot),
  "Gaps: " + JSON.stringify(c.biggestGaps),
  "Stale: " + JSON.stringify(c.staleExamples),
  c.error ? "Compare error: " + c.error : "",
  report.importError ? "Import error: " + report.importError : "",
].filter(Boolean);
console.log("\n" + lines.join("\n"));
