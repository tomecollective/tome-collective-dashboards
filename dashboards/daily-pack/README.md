# Daily pack game (working name: Playbook)

`tome-daily-pack` Worker: a free collecting game. Readers open a pack a day, fill a 120-card binder each
quarter and play two short games. Unlisted test version: the page asks search engines not to list it.

- **Who gets what:** any Tome subscription opens packs and keeps one binder across devices. Active paid
  subscribers get one extra pack a day (`EXTRA_PACK_FOR` in `worker/wrangler.toml`). Anyone not logged in
  can play the games as often as they like, with nothing saved but a high score on that device.
- **Login:** same as the dashboards. A Tome page or email links to
  `https://tome-daily-pack.tomecollective.workers.dev/?sid={{api_subscription_id}}`. The page remembers the id,
  takes it out of the address and sends it as `X-Tome-Sub`; the Worker checks it with tome-proxy
  (`GET /auth/subscription`). A forwarded personal link opens that reader's binder.
- **Buckets:** four 15-second quarters, each faster, with the last ten seconds and overtime fastest.
  Every 50 points adds ten seconds. **Page Turner:** three bookmarks, faster every page.
- **Scores:** one round of each game counts a day. The page sends the moves, and the Worker replays the round
  and works out the score itself. Weekly boards run Monday to Sunday, best five days added up, with bonus packs
  for the top 25.
- **Packs** are drawn on the server and saved in D1 (`tome-daily-pack`), so nothing opens twice.

## Changing things

Settings (name, pull rates, exchange, streaks, bonus packs) are in `src/config.js`, the games in `src/round.js`,
the drawings in `src/art.js`. Then:

```
python3 build.py            # writes worker/public/index.html, worker/worker.mjs and a local preview, daily-pack.html
node test/rules.mjs
node test/server.mjs        # Node 22 or newer
node test/simulate.mjs      # how long a binder takes to fill
```

`worker/public/index.html` and `worker/worker.mjs` are built files. Don't edit them by hand.

## Deploying (PowerShell)

```powershell
cd dashboards\daily-pack\worker
npx wrangler deploy
npx wrangler secret put TOME_INTERNAL_TOKEN   # same value as the other Workers
```

If that value isn't at hand, set `BEEHIIV_API_KEY` instead and the Worker asks Beehiiv itself.
The D1 database and its tables already exist (`worker/migrations/0001_binders.sql`).
Fonts: Titan One and Fredoka, both under the SIL Open Font License.
