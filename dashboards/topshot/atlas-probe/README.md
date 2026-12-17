# Atlas price test (read-only)

Tests Top Shot's public read service (`nbatopshot.com/api/atlas/public`, POST JSON with
`"product":"nba"`, no key) as the price source for tome-topshot:

1. From your PC: every listed edition via `EditionService/SearchEditions` (100 a page, about 1 page a second).
2. From a temporary Cloudflare preview (`wrangler dev --remote`, nothing deployed): 3 calls, to check the worker's network is allowed.
3. Reads tome-topshot's `editions:snapshot` and compares coverage and prices.

    node run.mjs <path-to-dashboards/topshot/worker> <report.json>

Reads only. Prices are market data for information; change-% fields are not used.
