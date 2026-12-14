# Tome Edge: NBA Top Shot — Prototype

## What this is
NBA/WNBA toggle, filters (player search, team, season, tier), sortable results table showing
population, burned count, circulating supply (population minus burned), last sale, and 30-day
average sale price per moment.

## Data status
Seed data only — 6 sample moments (3 NBA, 3 WNBA) for testing the toggle, filters, and sort
logic. Real population/burned/sale data requires read-only Cadence scripts against the TopShot
smart contract, scoped as its own dedicated build session in the roadmap (`worker/index.js` has
the exact handoff note for where that plugs in). The frontend and Worker response shape are
built to not need changes when real data replaces the seed — same `moments` array shape either
way.

## Set tiers

`worker/set-tiers.js` holds the NBA set tiers read on Top Shot's public marketplace on
Dec 14, 2026 (214 sets with one tier, 7 sets whose tier depends on edition size: the five
Anthology sets, NBA Cup, Champion's Path 2024). It is generated from
`/mnt/project-files/fastbreak-boards/topshot-set-tiers-filled.csv` by
`set-tiers/scripts/make_js.py` next to it. Prices (`moment-lowask`, `cf-lowask`) and
collection discounts use only these verified tiers; an edition whose set isn't on the
list has no tier there. The set list and editions routes apply them at read time
(`tierVerified` says which), and fall back to the old guess (name pattern or modal
mint count) only for display of sets not on the list, such as WNBA sets.

## How prices stay current

Every 5 minutes the worker reads Top Shot listing and sale events from the Flow chain
and updates each edition's low ask. Since Dec 14 2026:

- It reads up to 1,000 blocks a run (4 x 250), so it catches up after falling behind.
- It applies at most 400 events a run and stops only at the end of a block. The
  checkpoint is the last block it fully applied, so no listing or sale is skipped.
  (Before, events past the 400th in a range were dropped while the checkpoint moved
  on. That left sold listings showing as the low ask.)
- Listings and sales are applied in chain order, so a sale followed by a relist of
  the same Moment keeps the relist.
- "Prices as of" (`asOf` on the Fast Break low-ask routes) is the time of the last
  block read, stored as `checkpoint:time`. `/health` shows `checkpointTime` and
  `lagBlocks` (how far behind the chain head the index is).

Coverage limit: an edition shows a price only if its listing was seen since indexing
began. Listings made earlier, and still up, aren't known.

## My Collection (wallet lookup)
Text field for a Flow wallet address, "Look Up Value" button, computes a total using 30-day
average sale price. **Demo only today** — no real address-to-holdings mapping exists yet, so it
always shows the same demo result using the seed moments, clearly labeled as a demo so nobody
mistakes it for a real lookup of their actual wallet. Real version needs the Cadence script work
to query a specific account's actual on-chain holdings, same scoped build as the aggregate data.

Also supports a `?wallet=0x...` URL parameter — pre-fills and auto-runs the lookup. This is the
hook for a future personalized-link flow (e.g. a Beehiiv email with each subscriber's saved
wallet baked into their link), not wired to Beehiiv yet. A `Flow Wallet Address` custom field
already exists on the Beehiiv side, ready whenever that gets built.

## Filters implemented
- **League toggle** (NBA / WNBA) — filters which moments are visible and repopulates the
  Team/Season dropdowns to match, so you don't see WNBA teams while browsing NBA
- **Player name search** — live, case-insensitive substring match
- **Team** — dropdown, populated dynamically from whichever league is active
- **Season** — same, dynamic per league
- **Tier** — Common / Rare / Legendary
- All columns sortable by clicking the header, same click-to-toggle-direction pattern as the
  Fast Break dashboard

## Steps to run
1. `cd dashboards/topshot`
2. `wrangler dev` to test locally against seed data
3. `wrangler deploy` once confirmed working
4. Swap `YOUR_SUBDOMAIN` in `index.html` for the real deployed URL

## Not built yet
- Live Cadence/Flow data (the actual point of this dashboard — scoped separately)
- Tier gating (Edge-exclusive once Stripe/tiers are live — open for now, same as other dashboards)
- NFL All Day / Disney Pinnacle — parked per the roadmap until their data situations are clearer
