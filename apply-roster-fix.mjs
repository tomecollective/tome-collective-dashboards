import fs from "node:fs";
const file = process.argv[2];
let src = fs.readFileSync(file, "utf8");
const eol = src.includes("\r\n") ? "\r\n" : "\n";
src = src.replace(/\r\n/g, "\n");
const edits = [
[
`    const nextCursor = data.meta?.next_cursor;
    if (!nextCursor || pageData.length < 100) break;
    cursor = nextCursor;
  }
  return { players, requestsUsed };
}`,
`    const nextCursor = data.meta?.next_cursor;
    // Follow the cursor whenever one is returned (short pages can still have more behind them).
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  // Safety net: any requested team with zero players is fetched on its own.
  const have = new Set(players.map((p) => p.team?.id).filter((id) => id != null));
  for (const id of teamIds) {
    if (have.has(id)) continue;
    const solo = await leagueFetch(cfg, \`/players/active?team_ids[]=\${id}&per_page=100\`, env);
    requestsUsed += 1;
    players = players.concat(solo.data || []);
  }
  return { players, requestsUsed };
}`
],
[
`  if (snapshot.schema !== SNAPSHOT_SCHEMA) return false; // built before a data fix: rebuild`,
`  if (snapshot.schema !== SNAPSHOT_SCHEMA) return false; // built before a data fix: rebuild
  // Self-heal: a slate with a team that has no roster is partial, so never treat it as fresh.
  if (Array.isArray(snapshot.teamIds) && snapshot.teamIds.length) {
    const rostered = new Set((snapshot.roster || []).map((p) => p.teamId));
    if (snapshot.teamIds.some((id) => !rostered.has(id))) return false;
  }`
],
];
for (const [a] of edits) {
  const n = src.split(a).length - 1;
  if (n !== 1) { console.error("Anchor matched " + n + " times, aborting."); process.exit(1); }
}
for (const [a, b] of edits) src = src.replace(a, () => b);
fs.writeFileSync(file, src.replace(/\n/g, eol));
console.log("Patched " + file);
