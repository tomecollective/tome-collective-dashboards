# Playbook, the daily pack game (the hoop game inside it is Shot Clock)

`tome-daily-pack` Worker: a free collecting game. Readers open a pack a day, fill a 120-card binder each
quarter and play a short hoop game. Unlisted test version: the page asks search engines not to list it.

- **Who gets what:** any Tome subscription opens packs and keeps one binder across devices. Active paid
  subscribers get one extra pack a day, the Premium pack (`EXTRA_PACK_FOR` in `worker/wrangler.toml`). Anyone not logged in
  can play the game as often as they like, with nothing saved but a high score on that device.
- **Login:** same as the dashboards. A Tome page or email links to
  `https://tome-daily-pack.tomecollective.workers.dev/?sid={{api_subscription_id}}`. The page remembers the id,
  takes it out of the address and sends it as `X-Tome-Sub`; the Worker checks it with tome-proxy
  (`GET /auth/subscription`). A forwarded personal link opens that reader's binder.
- **Cards:** 30 cities in four rarities, plus five full-art Storybook cards a season that mark real games (two
  cities and a date, never the result). Each shows two numbers, like "121/120 · SB-1". The SB number (`sb` in `src/config.js`) never starts over, so the next season runs from SB-7 to SB-12. Only base and uncommon cards have a foil
  version, about 1 in 20 of them. Foils are counted separately, sit on top of the regular card in the binder and
  are never spent on exchanges. A swap (10 base, 6 uncommon, 4 rare or 2 legendary
  spares) has a 10% chance of a card one rarity up. For legendaries that's a Storybook card they don't have.
- **Coming back:** a new foil every 7 days in all, and a 14-day track of days in a row with an uncommon pack on day 4,
  a rare pack on day 9 and a legendary pack on day 14. Then the track starts again, and a missed day goes back to day 1. In Shot Clock, every 10 balls caught in a row pays 5 bonus points, and a miss or a wrong catch starts
  the count over. Touch screens get a thumb bar under the court, and a pause button holds Keep playing and Start over. A full binder brings the secret sixth Storybook card and gold card backs.
  The secret card is a stained glass window of five cities, a different five each season (`SECRETS` in `src/config.js`, drawn in `src/glass.js`).
- **Shot Clock:** four 10-second quarters, each faster, with the last five seconds faster still. Enough points add ten seconds of overtime, and each
  overtime is faster than the last. Everything but gold falls straight until then. Lights change and the crowd grows
  with each stretch. A ball that isn't caught cleanly bounces off the rim.
- **Points** are dated in `SCORING` (`src/round.js`), so a round always scores by the rules of its own day. From the board that starts
  January 4, 2027: basket 2, gold 3, rebound 1, and 3, 4 and 2 from the third overtime. A swish (dead center, first touch) adds 2; before that day it shows without points. Swish and rebound
  points count for the score but not toward overtime, which takes 40 points, then 50, 50, 75 and 5 more each time after that.
- **Shot Clock has two modes**, named in `MODES` (`src/config.js`): Top score mode, the timed game above with points, and Survival mode.
- **Survival mode** opens on `DAILY.from` (`src/config.js`), and until then the live site has no modes to pick. It is the daily challenge: stage after stage with no clock and no points, 20 makes to clear one, laid out from one seed a day that the Worker makes from its own secret, so
  everyone gets the same run. Every stage uses the mini bucket (`SURVIVAL.small`). Stage 1 is plain, stages 2 to 6 bring whistles, a bumper, bank shots, bricks and ice one at a time, 7 to 9 mix two and 10 mixes three (`twistsOf`, never announced in the game, with the speeds in `PACES`). After 10 the same climb starts over, faster each time, with other mixes, two bumpers and the block: catching it covers the rim, and the next ball bounces off. Every 10th stage has red lights and a shaking court. Three misses in one stage end the run. A miss is a
  ball that gets past, or a whistle or brick in the net. Three tries a day. The run is saved after each stage and waits until midnight Central, on any device;
  leaving in the middle of a stage ends the try. The day's board goes by stage, then balls caught (the `score` column), then who got there first. Guests play practice runs.
  Raise `SURVIVAL.v` in `src/round.js` with any change that a run under way can't survive: that day starts over for everyone, and foils already earned stay.
- **Leaderboards:** Top score mode switches between today and this week (from `DAILY.from`), and Survival has only the day's.
- **Foil packs:** one for clearing stage 1 of the day's run, and one for the top 3 of each mode each day, at most one of those a day per player
  (`DAILY` in `src/config.js`). A player with all 60 foils gets an uncommon card instead.
- **Try Monday's points early:** `?practice` on the game's address plays Shot Clock with the January 4 points. Nothing is sent or saved.
- **Totals:** `totals` counts rounds, seconds and points per day, by how far they got. No player ids.
- **Shot Clock scores:** any number of rounds a day. The first brings a pack; the best one of the day goes on the weekly
  board, so a player has seven scores a week at most and nothing is added up. The page sends the moves, and the
  Worker replays the round and works out the score itself. Packs go by each player's highest place, once: 3 bonus packs
  and a Storybook pack for 1st, 2 bonus and a legendary for 2nd and 3rd, 1 bonus and a rare for 4th to 10th, and 1 bonus
  for 11th to 25th. The one-card packs hold a card the player doesn't have yet, until they have them all.
- **Leaderboard names:** everyone starts with a made-up name and can type their own, 3 to 20 characters. The Worker
  checks the characters, a word filter (rot13 in `src/api.js`) and that nobody else has it. An admin can reset a name
  from the Gift packs box and stop that reader from typing another.
- **Seasons** are stored as `2027-Q1` and shown as `Q1 2027`.
- **Gifts:** anyone whose subscription id is in the `admins` table sees a Gift packs box and can send packs to one
  player or to everyone with a binder. The table is only changed by hand, and the Worker checks it on every gift.
- **Sharing:** a finished round of either mode, the binder and any card in it have a Share button: Post on X, the phone's own share sheet, Save picture and Copy link.
  Each share is a row in `shares` with a random code. `/s/<code>` is its public page and `/s/<code>.png` its picture, 1200 x 600, drawn in the Worker
  from `src/share.js` with the real card art. The score, streak and overtimes come from the Worker's own replay, and a card has to be in the reader's binder.
  The link, page and picture show the leaderboard name and nothing else: the subscription id never leaves the database. A reset name changes on old links too.
  A guest can share a round from the same day, checked by its signed seed, as "Guest player". If a picture can't be drawn, a plain one from `public/share` is shown.
- **Friend pack:** when someone new opens their first pack after coming in on a reader's link, both get a bonus pack (`SHARE` in `src/config.js`). Each reader gets it once a
  week at most. Only a brand new binder on an active subscription counts, once, and not on a device that has opened a binder before. Nothing is given for
  posting or sharing, and the post, page and picture never mention packs as a reward, because X's developer policy rules out compensating people for actions on X.
- **Home button:** goes to `HOME_URL` in `src/config.js`, the Tome front page.
- **Packs** are drawn on the server and saved in D1 (`tome-daily-pack`), so nothing opens twice.

## Going public

1. Make the Tome page at `LOGIN_URL` (`src/config.js`), a web post whose Play button links to
   `https://tome-daily-pack.tomecollective.workers.dev/?sid={{api_subscription_id | none}}`. The "Log in" buttons in the game go there.
2. Search engines are allowed in: `worker/public/_headers` has no `X-Robots-Tag: noindex` line. Put it back to hide the game.
3. Clear any test rows from the `binders`, `rounds`, `nicks` and `gifts` tables.
4. Link the game from the Tome front page.

## Changing things

Settings (name, pull rates, exchange, streaks, bonus packs) are in `src/config.js`, the game in `src/round.js`,
the drawings in `src/art.js`, `src/stories.js` and `src/glass.js`. A new season needs five new Storybook cards and a new
secret card. Each marks a game played before that season starts. Paris (January 14, 2027) already waits in Q2 2027 as SB-7. A card
that changes seasons midway goes in `MOVED` in `src/config.js`, so a copy already pulled turns into the card that took its place. Tapping a card shows a fun fact
from `src/facts.js`, with every source in `docs/facts-2027-Q1.md`. A new season can have its own set; without one it keeps the last. Then:

```
python3 build.py            # writes worker/public/index.html, worker/worker.mjs and a local preview, daily-pack.html
node test/rules.mjs
node test/server.mjs        # Node 22 or newer
node test/pictures.mjs /tmp   # a few share pictures as PNGs
node test/simulate.mjs      # how long a binder takes to fill
node test/bots.mjs          # players of four skill levels; add survival or a date
```

`worker/public/index.html` and `worker/worker.mjs` are built files. Don't edit them by hand.

## Deploying (PowerShell)

```powershell
cd dashboards\daily-pack\worker
npx wrangler d1 execute tome-daily-pack --remote -y --file migrations/0003_survival.sql   # once, before the first deploy with Survival. Safe to run again
npx wrangler deploy
npx wrangler secret put TOME_INTERNAL_TOKEN   # same value as the other Workers
```

If that value isn't at hand, set `BEEHIIV_API_KEY` instead and the Worker asks Beehiiv itself.
The D1 database and its tables already exist (`worker/migrations/0001_binders.sql`, `0002_shares.sql` for sharing and `0003_survival.sql` for Survival).
`worker/index.mjs` is the Worker's entry. What's in `worker/share/`, and its licenses, is in `worker/share/LICENSES.md`.
Fonts: Titan One and Fredoka, both under the SIL Open Font License.
