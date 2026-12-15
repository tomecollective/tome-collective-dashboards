# Atlas listings probe (read-only)

Tests Dapper's public `GetCheapestListingsPerEdition` endpoint from your PC and from a
temporary Cloudflare preview (`wrangler dev --remote`, nothing deployed), then reads the
tome-topshot `editions:snapshot` for comparison. It changes nothing.

    node run.mjs <path-to-dashboards/topshot/worker> <report.json>
