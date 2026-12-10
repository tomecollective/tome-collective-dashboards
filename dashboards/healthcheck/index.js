// Tome Analytics -- Health Check & Auto-Rollback
//
// Runs on a Cron Trigger (configured in Cloudflare dashboard, not in this file --
// browser-based setup, see monitoring/healthcheck/README.md).
//
// What this does, in order, every run:
//   1. Pings all three dashboard Worker APIs
//   2. Validates each response is not just HTTP 200, but actually shaped correctly
//      (has the expected top-level data key with real content)
//   3. Logs the result to KV so there's a status history, not just "last known state"
//   4. On any failure, posts a Discord alert with specifics (which dashboard, what
//      went wrong, when)
//   5. Attempts an automated rollback of the failing Worker to its last known-good
//      deployed version
//
// Step 5 (rollback) has been live-tested: a dashboard Worker was deliberately
// broken, the scheduled handler was triggered manually, and the Deployments tab
// confirmed traffic reverted to the prior known-good version. See the README for
// the exact procedure to re-run this test after future changes.
// If the rollback call fails for any reason, this still completes steps 1-4, so a
// human still gets alerted even if the auto-fix itself doesn't work.
//
// Rollback guards (added 2026-11-05 after the Oct 25-26 ping-pong, where every
// timeout flipped tome-fastbreak and tome-tcg between their two latest versions):
//   - a timeout is never a rollback reason (the Workers answer in <1s outside
//     their refresh windows; a slow check is the check, not the deploy);
//   - only HTTP 5xx or a failed shape check is rollback-eligible, and only after
//     two consecutive eligible failures (state in HEALTHCHECK_KV);
//   - the candidate must differ from the live version and must not be a version
//     this Worker has already rolled back from (remembered in KV forever);
//   - the check timeout is 25s.

// NOTE: url is kept only for logging/reference -- actual requests go through the
// service binding (see `binding` below), not a public fetch. Workers on
// *.workers.dev cannot fetch() other Workers' *.workers.dev URLs directly
// (Cloudflare blocks this as an anti-loop protection -- error 1042 / HTTP 404
// with no invocation of the target Worker). Service bindings route the request
// Worker-to-Worker internally and bypass that restriction entirely.
// The dashboard data routes are subscriber-gated (X-Tome-Key). This Worker
// presents TOME_SUBSCRIBER_KEY (encrypted variable) so the shape checks see
// the real payload; a missing/wrong key surfaces as a failure here rather
// than silently passing on a 401 or a teaser.
const TARGETS = [
  {
    name: "fastbreak",
    url: "https://tome-fastbreak.tomecollective.workers.dev/api/fastbreak",
    path: "/api/fastbreak",
    binding: "FASTBREAK_SERVICE",
    gated: true,
    validate: (data) => Array.isArray(data.players),
    scriptName: "tome-fastbreak", // must match the actual Worker's name in Cloudflare
  },
  {
    name: "tcg",
    url: "https://tome-tcg.tomecollective.workers.dev/api/chase-index",
    path: "/api/chase-index",
    binding: "TCG_SERVICE",
    gated: true,
    // A teaser (no/invalid key) has sets: [] -- treat that as a failure.
    validate: (data) => Array.isArray(data.sets) && data.sets.length > 0 && !data.teaser,
    scriptName: "tome-tcg",
  },
  {
    name: "topshot",
    url: "https://tome-topshot.tomecollective.workers.dev/api/topshot",
    path: "/api/topshot",
    binding: "TOPSHOT_SERVICE",
    validate: (data) => Array.isArray(data.moments),
    scriptName: "tome-topshot",
  },
];

const CHECK_TIMEOUT_MS = 25000;        // was 10s; the refresh windows can push a cold read past that
const CONSECUTIVE_FAILURES_REQUIRED = 2; // eligible failures in a row before any rollback
const KV_CONSEC = (name) => `rollback:consecutive:${name}`;
const KV_BAD = (scriptName) => `rollback:bad_versions:${scriptName}`;

// Classify a failure so the scheduler can decide whether it is rollback-eligible.
// "timeout" and "config" never roll back; "http5xx" and "shape" do (after the
// consecutive-failure threshold). Anything else ("http4xx", "error") does not:
// a 401/403 is a key problem, not a deploy problem.
function isRollbackEligible(result) {
  return result.kind === "http5xx" || result.kind === "shape";
}

async function checkTarget(target, env) {
  try {
    const service = env[target.binding];
    if (!service) {
      return { name: target.name, healthy: false, kind: "config", reason: `Missing service binding ${target.binding} -- bind it in Settings > Bindings` };
    }
    // Service binding fetch: routed Worker-to-Worker internally, not over the
    // public network, so the workers.dev-to-workers.dev restriction doesn't apply.
    const headers = {};
    if (target.gated) {
      if (!env.TOME_SUBSCRIBER_KEY) {
        return { name: target.name, healthy: false, kind: "config", reason: "TOME_SUBSCRIBER_KEY variable is not set on the healthcheck Worker (data routes are subscriber-gated)" };
      }
      headers["X-Tome-Key"] = env.TOME_SUBSCRIBER_KEY;
    }
    const res = await service.fetch(`https://${target.name}${target.path}`, { headers, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    if (!res.ok) {
      return { name: target.name, healthy: false, kind: res.status >= 500 ? "http5xx" : "http4xx", reason: `HTTP ${res.status}` };
    }
    const data = await res.json();
    if (data && (data.teaser === true || data.locked === true)) {
      // A gate rejection is a key problem on this Worker, never a bad deploy.
      return { name: target.name, healthy: false, kind: "auth", reason: "Gate returned a teaser/locked payload -- check TOME_SUBSCRIBER_KEY (no rollback)" };
    }
    if (!target.validate(data)) {
      return { name: target.name, healthy: false, kind: "shape", reason: "Response shape invalid -- got 200 but data doesn't match expected structure" };
    }
    return { name: target.name, healthy: true, kind: null, reason: null };
  } catch (err) {
    const timedOut = err && (err.name === "TimeoutError" || err.name === "AbortError" || /timed? ?out/i.test(err.message || ""));
    return {
      name: target.name,
      healthy: false,
      kind: timedOut ? "timeout" : "error",
      reason: timedOut ? `Timed out after ${CHECK_TIMEOUT_MS / 1000}s (no rollback: a slow check is not a bad deploy)` : (err.message || "Request failed"),
    };
  }
}

// -- Freshness checks (alert only, never rollback) -----------------------------
// A stopped cron or a refresh that keeps failing leaves the data routes
// returning perfectly well-shaped, stale payloads -- invisible to the checks
// above. These read the pipelines' own status endpoints. Rolling back a
// deployment doesn't fix "the cron didn't run", so these only alert.
const FRESHNESS = [
  {
    name: "fastbreak-refresh",
    binding: "FASTBREAK_REFRESH_SERVICE", // -> tome-fastbreak-refresh
    path: "/api/fastbreak/health",
    check: (h) => {
      const problems = [];
      for (const [league, s] of Object.entries(h.leagues || {})) {
        const intervalMs = (s.cronIntervalMinutes || 30) * 60 * 1000;
        const window = 2 * intervalMs + 5 * 60 * 1000; // two ticks + slack
        if (s.lastCronTickAgeMs == null) problems.push(`${league}: cron has never ticked`);
        else if (s.lastCronTickAgeMs > window) problems.push(`${league}: cron last ticked ${Math.round(s.lastCronTickAgeMs / 60000)} min ago (expected every ${s.cronIntervalMinutes} min)`);
        if (!s.seasonActive) continue;
        if (s.lastCronError) problems.push(`${league}: last cron error: ${s.lastCronError}`);
        if (s.latestAgeMs == null) problems.push(`${league}: no latest snapshot in KV`);
        else if (s.latestAgeMs > window) problems.push(`${league}: latest snapshot is ${Math.round(s.latestAgeMs / 60000)} min old`);
        if (s.fulldataAgeMs != null && s.fulldataAgeMs > 30 * 60 * 60 * 1000) problems.push(`${league}: Full Data is ${Math.round(s.fulldataAgeMs / 3600000)} h old (rebuilds ~daily)`);
      }
      return problems;
    },
  },
  {
    name: "tcg-refresh",
    binding: "TCG_SERVICE",
    path: "/api/refresh-status",
    check: (st) => {
      const problems = [];
      if (!st || !st.ranAt) return ["no refresh has ever run (refresh:last_status missing)"];
      const ageMs = Date.now() - Date.parse(`${st.ranAt}T10:30:00Z`); // cron ticks 10:00-10:59 UTC; publish lands ~10:30
      if (st.published !== true) problems.push(`last run on ${st.ranAt} did not publish (${st.reason || st.publishError || `${st.failed}/${st.total} cards failed`})`);
      if (ageMs > 36 * 60 * 60 * 1000) problems.push(`last run was ${st.ranAt}, more than 36h ago`);
      // Roster health (fields added to the status record 2026-11-20). Any
      // in-index card with no JustTCG history blanks the index chart.
      if (Array.isArray(st.unresolved) && st.unresolved.length) {
        problems.push(`${st.unresolved.length} index holding(s) have no JustTCG history -- pin justtcg_card_id in KV: ${st.unresolved.slice(0, 3).join("; ")}${st.unresolved.length > 3 ? "; ..." : ""}`);
      }
      if (Array.isArray(st.staleHoldings) && st.staleHoldings.length >= 3) {
        problems.push(`${st.staleHoldings.length} index holdings have no price point in 7+ days: ${st.staleHoldings.slice(0, 3).join("; ")}${st.staleHoldings.length > 3 ? "; ..." : ""}`);
      }
      if (st.indexSeriesLastDate && st.indexSeriesLastDate < st.ranAt) {
        problems.push(`index series ends ${st.indexSeriesLastDate}, run was ${st.ranAt} -- chart will lag`);
      }
      return problems;
    },
  },
  {
    // tome-proxy (Raw & Graded): daily 14:00 UTC pipeline -- raw snapshot, graded
    // PSA prices (a third of the catalog per day), score history, preview card + Discord digest.
    // /health is ungated, metadata only, and does its own reasoning: it returns the
    // problem list, so the check just relays it (and adds a shape guard).
    name: "tome-proxy",
    binding: "PROXY_SERVICE", // -> tome-proxy
    path: "/health",
    check: (h) => {
      if (!h || !Array.isArray(h.problems)) return ["/health returned an unexpected shape"];
      return h.problems.slice();
    },
  },
];

// -- Worker error-rate check (alert only) --------------------------------------
// Cloudflare's Notifications catalogue has no Workers error-rate alert type
// on this account (53 types, only "Pages Project updates" touches Workers/
// Pages), so this Worker queries the GraphQL Analytics API instead: errors
// and invocations per script over the last hour. Needs the existing
// CLOUDFLARE_API_TOKEN to also carry "Account Analytics: Read".
const ERROR_RATE_SCRIPTS = ["tome-fastbreak", "tome-fastbreak-refresh", "tome-tcg", "tome-topshot", "tome-proxy", "tome-healthcheck"];
const ERROR_RATE_THRESHOLD = 0.05; // 5% of invocations in the last hour
const ERROR_MIN_COUNT = 3; // ...and at least this many errors (a single blip isn't worth a ping)

async function checkErrorRates(env) {
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  if (!apiToken || !accountId) return { name: "worker-errors", healthy: false, reason: "Missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID" };
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const query = `query($account: String!, $since: Time!, $scripts: [String!]) {
    viewer { accounts(filter: { accountTag: $account }) {
      workersInvocationsAdaptive(limit: 100, filter: { datetime_geq: $since, scriptName_in: $scripts }) {
        dimensions { scriptName }
        sum { requests errors }
      }
    } }
  }`;
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { account: accountId, since, scripts: ERROR_RATE_SCRIPTS } }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();
    if (data.errors?.length) {
      return { name: "worker-errors", healthy: false, reason: `Analytics API error (token needs Account Analytics: Read): ${data.errors[0].message}`.slice(0, 200) };
    }
    const rows = data.data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive || [];
    const totals = {};
    for (const r of rows) {
      const t = (totals[r.dimensions.scriptName] ||= { requests: 0, errors: 0 });
      t.requests += r.sum.requests || 0;
      t.errors += r.sum.errors || 0;
    }
    const problems = [];
    for (const [script, t] of Object.entries(totals)) {
      const rate = t.requests ? t.errors / t.requests : 0;
      if (t.errors >= ERROR_MIN_COUNT && rate >= ERROR_RATE_THRESHOLD) {
        problems.push(`${script}: ${t.errors} errors / ${t.requests} invocations in the last hour (${Math.round(rate * 100)}%)`);
      }
    }
    return problems.length ? { name: "worker-errors", healthy: false, reason: problems.join("; ") } : { name: "worker-errors", healthy: true, reason: null, totals };
  } catch (err) {
    return { name: "worker-errors", healthy: false, reason: err.message || "Analytics request failed" };
  }
}

async function checkFreshness(target, env) {
  try {
    const service = env[target.binding];
    if (!service) return { name: target.name, healthy: false, reason: `Missing service binding ${target.binding} -- bind it in Settings > Bindings` };
    const res = await service.fetch(`https://${target.name}${target.path}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return { name: target.name, healthy: false, reason: `HTTP ${res.status} from ${target.path}` };
    const problems = target.check(await res.json());
    return problems.length ? { name: target.name, healthy: false, reason: problems.join("; ") } : { name: target.name, healthy: true, reason: null };
  } catch (err) {
    return { name: target.name, healthy: false, reason: err.message || "Request failed or timed out" };
  }
}

async function alertDiscordFreshness(webhookUrl, failures) {
  const lines = failures.map(f => `- **${f.name}**: ${f.reason}`).join("\n");
  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: `Tome Analytics pipeline warning (no rollback -- freshness / error-rate, needs a look)\n${lines}` }),
  });
}

async function alertDiscord(webhookUrl, failures, rollbackPlan = {}) {
  const lines = failures.map(f => {
    const plan = rollbackPlan[f.name];
    const note = plan ? ` _(${plan})_` : "";
    return `- **${f.name}**: ${f.reason}${note}`;
  }).join("\n");
  const anyRollback = Object.values(rollbackPlan).some(p => p === "rolling back");
  const body = {
    content: `Tome Analytics health check failure\n${lines}\n\n${anyRollback
      ? "Attempting automated rollback where marked -- check this channel for a follow-up message confirming whether that worked."
      : "No rollback attempted this run (see notes per line)."}`,
  };
  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function alertDiscordRollbackResult(webhookUrl, target, success, detail) {
  const body = {
    content: success
      ? `Auto-rollback succeeded for **${target}** -- reverted ${detail || ""}. The version rolled back from is now blocked from auto-redeploy; clear \`rollback:bad_versions:*\` in HEALTHCHECK_KV after a real fix ships.`
      : `Auto-rollback did NOT succeed for **${target}**: ${detail}\nThis needs a human to look at it directly.`,
  };
  await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

// Live-tested against Cloudflare's current Worker deployments API: a dashboard
// Worker was deliberately deployed with a broken response, the scheduled handler
// was triggered manually, and the Deployments tab confirmed traffic was actually
// reverted to the prior known-good version. See README for the test procedure.
async function attemptRollback(env, scriptName) {
  const apiToken = env.CLOUDFLARE_API_TOKEN;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  if (!apiToken || !accountId) {
    return { success: false, detail: "Missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID env variable" };
  }

  try {
    const listRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}/deployments`,
      { headers: { "Authorization": `Bearer ${apiToken}` } }
    );
    const listData = await listRes.json();
    if (!listData.success || !listData.result?.deployments?.length) {
      return { success: false, detail: "Could not list deployments -- check API token permissions (needs Workers Scripts edit)" };
    }

    const deployments = listData.result.deployments;
    const versionOf = (d) => d?.versions?.[0]?.version_id || null;
    const liveVersionId = versionOf(deployments[0]);
    if (!liveVersionId) {
      return { success: false, detail: "Could not find a version_id on the live deployment -- check the deployments API response shape" };
    }

    // Versions this Worker has already rolled back from. Never redeploy one:
    // that is exactly the ping-pong (roll back to B, B fails, "previous" is A
    // again, roll back to A, A fails, ...).
    const badKey = KV_BAD(scriptName);
    const bad = new Set((await env.HEALTHCHECK_KV.get(badKey, "json")) || []);

    // Candidate: the newest prior deployment whose version is not live and not
    // known-bad. deployments[0] is live, so start at [1].
    let candidateId = null;
    for (const d of deployments.slice(1)) {
      const id = versionOf(d);
      if (!id || id === liveVersionId || bad.has(id)) continue;
      candidateId = id;
      break;
    }
    if (!candidateId) {
      return { success: false, detail: `No eligible prior version: live is ${liveVersionId.slice(0, 8)}, ${bad.size} version(s) already rolled back from. Redeploy from the repo.` };
    }

    // Remember the version we are leaving BEFORE the deploy, so a failed deploy
    // call cannot leave it eligible next run.
    bad.add(liveVersionId);
    await env.HEALTHCHECK_KV.put(badKey, JSON.stringify([...bad]));

    const rollbackRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}/deployments`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          strategy: "percentage",
          versions: [{ version_id: candidateId, percentage: 100 }],
        }),
      }
    );
    const rollbackData = await rollbackRes.json();
    if (!rollbackData.success) {
      return { success: false, detail: JSON.stringify(rollbackData.errors || "Unknown API error") };
    }
    return { success: true, detail: `${liveVersionId.slice(0, 8)} -> ${candidateId.slice(0, 8)}` };
  } catch (err) {
    return { success: false, detail: err.message };
  }
}

// Consecutive eligible-failure counter per target. Returns the new count.
async function bumpConsecutive(env, name, eligible) {
  const key = KV_CONSEC(name);
  if (!eligible) {
    await env.HEALTHCHECK_KV.put(key, "0");
    return 0;
  }
  const prev = parseInt((await env.HEALTHCHECK_KV.get(key)) || "0", 10) || 0;
  const next = prev + 1;
  await env.HEALTHCHECK_KV.put(key, String(next));
  return next;
}

export default {
  async fetch(request, env, ctx) {
    // Manual trigger for testing -- visit this Worker's URL directly to run a
    // check on demand instead of waiting for the next scheduled run.
    const [results, freshness, errorRates] = await Promise.all([
      Promise.all(TARGETS.map(t => checkTarget(t, env))),
      Promise.all(FRESHNESS.map(t => checkFreshness(t, env))),
      checkErrorRates(env),
    ]);
    return new Response(JSON.stringify({ checked_at: new Date().toISOString(), results, freshness, errorRates }, null, 2), {
      headers: { "Content-Type": "application/json" },
    });
  },

  async scheduled(event, env, ctx) {
    const [results, freshness, errorRates] = await Promise.all([
      Promise.all(TARGETS.map(t => checkTarget(t, env))),
      Promise.all(FRESHNESS.map(t => checkFreshness(t, env))),
      checkErrorRates(env),
    ]);
    freshness.push(errorRates); // alert-only, same de-duplicated channel as freshness

    // Log every run to KV, not just failures, so there's a real history.
    const logEntry = { checked_at: new Date().toISOString(), results, freshness };
    await env.HEALTHCHECK_KV.put(`check:${Date.now()}`, JSON.stringify(logEntry));

    // Freshness problems: alert only. Re-alert at most once per 6 hours per
    // problem set so a stale pipeline doesn't spam the channel every hour.
    const staleFailures = freshness.filter(r => !r.healthy);
    if (staleFailures.length && env.DISCORD_WEBHOOK_URL) {
      const signature = staleFailures.map(f => `${f.name}:${f.reason}`).join("|");
      const last = await env.HEALTHCHECK_KV.get("freshness:last_alert", "json");
      if (!last || last.signature !== signature || Date.now() - last.at > 6 * 60 * 60 * 1000) {
        await alertDiscordFreshness(env.DISCORD_WEBHOOK_URL, staleFailures);
        await env.HEALTHCHECK_KV.put("freshness:last_alert", JSON.stringify({ signature, at: Date.now() }));
      }
    }

    // Update the consecutive-failure counters for every target, healthy or not,
    // so one good run resets the clock.
    const plan = {};
    const toRollBack = [];
    for (const r of results) {
      const eligible = !r.healthy && isRollbackEligible(r);
      const count = await bumpConsecutive(env, r.name, eligible);
      if (r.healthy) continue;
      if (!eligible) {
        plan[r.name] = r.kind === "timeout" ? "no rollback: timeout" : `no rollback: ${r.kind}`;
      } else if (count < CONSECUTIVE_FAILURES_REQUIRED) {
        plan[r.name] = `no rollback yet: ${count}/${CONSECUTIVE_FAILURES_REQUIRED} consecutive`;
      } else {
        plan[r.name] = "rolling back";
        toRollBack.push(r);
      }
    }

    const failures = results.filter(r => !r.healthy);
    if (failures.length === 0) return; // all healthy, nothing to do

    if (env.DISCORD_WEBHOOK_URL) {
      await alertDiscord(env.DISCORD_WEBHOOK_URL, failures, plan);
    }

    for (const failure of toRollBack) {
      const target = TARGETS.find(t => t.name === failure.name);
      const rollbackResult = await attemptRollback(env, target.scriptName);
      // Whatever happened, the next run starts a fresh count: a successful
      // rollback needs two new failures to roll again, and a refused one
      // should not retry every tick.
      await env.HEALTHCHECK_KV.put(KV_CONSEC(failure.name), "0");
      if (env.DISCORD_WEBHOOK_URL) {
        await alertDiscordRollbackResult(env.DISCORD_WEBHOOK_URL, failure.name, rollbackResult.success, rollbackResult.detail);
      }
    }
  },
};
