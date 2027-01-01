// How long does a binder take? node test/simulate.mjs
import fs from "fs"; const dir = new URL("../src/", import.meta.url);
const src = ["config.js", "engine.js"].map(f => fs.readFileSync(new URL(f, dir), "utf8")).join("\n");
const G = new Function(src + "; return {freshState,rollTo,addDays,openPack,sparesOf,missingOf,canExchange,exchange,ownedCount,RARITIES,CONFIG};")();
if (process.argv[2]) [G.CONFIG.EXCHANGE.base, G.CONFIG.EXCHANGE.uncommon, G.CONFIG.EXCHANGE.rare, G.CONFIG.EXCHANGE.legendary] = process.argv[2].split(",").map(Number); // try other swap costs: node test/simulate.mjs 10,6,4,2
const N = 400;
for (const packs of [1, 2, 3]) {
  const done = []; let have90 = 0, tales = 0;
  for (let i = 0; i < N; i++) {
    let day = "2027-01-01"; const S = G.freshState(day); S.subscriber = packs > 2; let at = Infinity;
    for (let d = 1; d <= 90; d++) {
      G.rollTo(S, day);
      if (packs > 1) S.today.round.n = 1;
      for (const k of ["daily", "subscriber", "hoop"]) G.openPack(S, k); for (const k of ["held", "uncommonPack", "rarePack", "legendPack"]) while (G.openPack(S, k));
      for (const r of G.RARITIES) while (G.exchange(S, r));
      if (G.ownedCount(S.cur) === 120) at = Math.min(at, d); day = G.addDays(day, 1);
    }
    done.push(at); have90 += G.ownedCount(S.cur); tales += Object.keys(S.cur.cards).filter(k => /story/.test(k)).length;
  }
  done.sort((a, b) => a - b);
  console.log(`${packs * 5} cards a day: filled by day 90 in ${Math.round(done.filter(x => x < 1e9).length / N * 100)}% of runs, median day ${done[N / 2]}, average ${(have90 / N).toFixed(0)} of 120 and ${(tales / N).toFixed(1)} of 5 Storybook cards`);
}
