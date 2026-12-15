// Runs the probe from this PC and from a temporary Cloudflare preview (wrangler dev --remote,
// nothing deployed), then reads our own price snapshot for comparison. Read-only.
import { spawn, execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { runProbe } from "./atlas-probe.mjs";

const workerDir = process.argv[2];
const outFile = process.argv[3];
const here = process.cwd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { readOnly: true, ranAt: new Date().toISOString() };

console.log("1/3 Calling the endpoint from this PC...");
report.fromPC = await runProbe("your-pc");

console.log("2/3 Starting a temporary Cloudflare preview (nothing is deployed)...");
const dev = spawn("npx --yes wrangler dev --remote --port 8799", { cwd: here, shell: true, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
dev.stdout.on("data", (d) => (log += d));
dev.stderr.on("data", (d) => (log += d));
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  await sleep(3000);
  try { up = (await fetch("http://127.0.0.1:8799/ping")).ok; } catch {}
}
if (up) {
  try {
    const r = await fetch("http://127.0.0.1:8799/probe", { signal: AbortSignal.timeout(180000) });
    const t = await r.text();
    try { report.fromCloudflare = JSON.parse(t); } catch { report.fromCloudflare = { status: r.status, text: t.slice(0, 1500) }; }
  } catch (e) { report.fromCloudflare = { error: String(e) }; }
} else {
  report.fromCloudflare = { error: "preview did not start", logTail: log.slice(-1500) };
}
try { execSync(process.platform === "win32" ? `taskkill /pid ${dev.pid} /T /F` : `kill ${dev.pid}`, { stdio: "ignore" }); } catch {}

console.log("3/3 Reading our current price snapshot...");
try {
  const raw = execSync("npx wrangler kv key get editions:snapshot --namespace-id 7108bac0b9cb4495b188b93463476ec3 --remote", { cwd: workerDir, encoding: "utf8", maxBuffer: 1e9 });
  const snap = JSON.parse(raw.slice(raw.indexOf("{")));
  const eds = snap.editions || [];
  const pick = (re) => eds.filter((e) => re.test(e.playerName || "")).map((e) => ({ setID: e.setID, playID: e.playID, set: e.setName, lowAsk: e.lowAsk, listings: e.activeListingCount ?? null }));
  report.ourSnapshot = {
    builtAt: snap.builtAt,
    editions: eds.length,
    withLowAsk: eds.filter((e) => e.lowAsk != null).length,
    sampleKeys: Object.keys(eds[0] || {}).slice(0, 40),
    mirotic: pick(/Miroti/i).slice(0, 15),
    frazier: pick(/Walt Frazier/i).slice(0, 15),
  };
} catch (e) { report.ourSnapshot = { error: String(e).slice(0, 500) }; }

writeFileSync(outFile, JSON.stringify(report, null, 1));
const sum = (p) => (p?.calls || []).map((c) => `${JSON.stringify(c.body)} -> ${c.status ?? c.error}`).join(" | ");
console.log("\nFrom PC:         " + sum(report.fromPC));
console.log("From Cloudflare: " + (sum(report.fromCloudflare) || JSON.stringify(report.fromCloudflare).slice(0, 300)));
console.log("Our snapshot:    " + (report.ourSnapshot.editions ?? report.ourSnapshot.error) + " editions");
