# tome-gifts

One-claim pages for the Tome Sports Issue 100 countdown gifts (Issues 91–100, Dec 20–29, 2026).

NBA Top Shot no longer makes gift links, only direct gifts. So each hidden Moment in an
issue links to this Worker instead. The first subscriber to submit their Top Shot username
claims that Moment; everyone after sees "already claimed". David gets the username and
gifts the Moment by hand on Top Shot.

Live at `https://tome-gifts.tomecollective.workers.dev` once deployed.

## What a reader sees

1. They click the gift line in their Tome Sports email. The link carries Beehiiv's
   `{{api_subscription_id}}` merge tag, so the Worker knows which subscriber clicked.
2. The Worker checks that subscription is active on the publication (any tier).
3. They type their Top Shot username twice and press **Claim this Moment**.
4. The first claim wins (D1 primary key). Later visitors see when it was claimed, never who.

Only the Top Shot username is collected. No address, ID number or email.

Copy stays OBA-safe: "A free thank-you gift for Tome Sports readers. No purchase needed.
The gifts have nothing to do with our leans or results." Readers "find" and "claim", never "win".
No dollar values anywhere.

## Rules the Worker enforces

- **One claim per Moment**, atomic, even with several readers at once.
- **Subscribers only**: the `sid` must be an active Beehiiv subscription. A link opened
  from the web version, a test send with an unrendered merge tag, or no `sid` gets
  "open this from your email" plus the subscribe link.
- **One Moment per reader per issue** (`LIMIT_SCOPE = "issue"`) for the Issue 91 to 100 links,
  and **one per reader per Central calendar day** for the `DAILY` Moments, checked by
  subscription id and by username. Set `LIMIT_SCOPE` to `run` for one per reader across the countdown, or
  `none` for no limit. The `TEST` Moment never counts.
- **Opens at 12:00 a.m. Central** on its issue date (see `moments.js`); before that the
  link says "opens with Issue N on …". Links stop working after `GIFTS_CLOSE_DATE`.
- A forwarded email carries the original reader's `sid`, so whoever opens it claims in
  that reader's name and uses up that reader's limit.

## Carryover into Issue 100

Any Moment from Issues 91 to 99 that nobody has claimed by **9:00 p.m. Central on Monday,
Dec 28** (`GIFTS_CARRYOVER_CUTOFF`) moves to Issue 100:

- Its old link closes at the cutoff and says "This Moment moved to Issue 100".
- A second link for the same Moment (`/g/r-91-a-<token>`, its own token) opens with Issue 100
  at 12:00 a.m. Central on Dec 29.
- Both links share one claim row keyed on the original id (`91-A`), so a Moment can never be
  claimed twice. A Moment claimed through the old link before the cutoff shows "already
  claimed" on its Issue 100 link, so only Moments still open at the cutoff go in Issue 100.
- A carryover claim is stored with `issue = 100` and counts toward the Issue 100 limit
  (one per reader per issue), so every Moment in Issue 100 goes to a different reader.
- Only the Moments in `CARRYOVER.ids` (or the `GIFTS_CARRYOVER_IDS` var) move: David's 10 (Dec 28),
  the Rares and Rookie Debuts plus five Commons. Any other Moment still open at the cutoff is
  **held**: its old link says "This link has closed", it gets no Issue 100 link, and it stays
  unclaimed for a later giveaway.
- The admin page lists every Issue 100 carryover link at the bottom, in one box to copy.
  Player names still come from `GIFT_LABELS` under the original id, so no secret changes.

## Daily Moments (Issues 102 to 104)

The nine held Moments are given away three a day from Dec 31 to Jan 2, named with their serial
numbers in the Fast Break section of Tome Sports. `DAILY` in `moments.js` sets each one's new
issue, date and label.

- Each opens at 12:00 a.m. Central on its new date through its `/g/r-…` link. Its old link stays closed.
- The page names the player and serial instead of saying "You found".
- The claim row is still keyed on the original id (`93-C`), stored with the new issue number,
  and the limit is one daily Moment per reader per Central calendar day (scope `day:2027-01-02`).
  Claims from earlier days or issues don't count against it, and a link still open the next
  day works under that day's limit.
- `99-A`, the one Rare here, went unclaimed in Issue 100. From Jan 2 it is a daily Moment any
  reader can claim, on the same `/g/r-99-a-…` link it had in Issue 100.
- The admin page shows each new link under the old one. Links close on `GIFTS_CLOSE_DATE`.

## Claim links

```
https://tome-gifts.tomecollective.workers.dev/g/<moment>-<token>?sid={{api_subscription_id}}
```

`<moment>` is e.g. `91-a`; `<token>` is 12 hex characters derived from `GIFTS_LINK_SECRET`,
so links can't be guessed from this public repo. The admin page lists every full link,
ready to paste into the email-only gift block. Changing `GIFTS_LINK_SECRET` changes every link.

## How David hears about claims

- **Discord** (optional `GIFTS_DISCORD_WEBHOOK_URL`): one message per claim with the issue,
  Moment, Top Shot username and time. No subscriber id goes to Discord.
- **Admin page**: `/admin?token=<GIFTS_ADMIN_TOKEN>` shows all 26 Moments (plus the 22 Issue 100 carryover links) with status
  (open, claimed, gifted), username, time, subscriber id, the email link, and buttons
  **Mark gifted**, **Undo gifted** and **Reopen** (removes the claim so the link works again).
  `/admin/claims.json?token=…` gives the same as JSON.
- **D1**: table `gift_claims` in `tome-routine-data`, readable by Claude routines.

## Setup (PowerShell)

From this folder, after the PR is merged:

```powershell
npx wrangler d1 execute tome-routine-data --remote --file=migrations/0001_gift_claims.sql
# then set the secrets listed in wrangler.toml and run:
npx wrangler deploy
```

`GIFT_LABELS` is an optional JSON secret mapping Moment ids to player names
(`{"91-A":"Breanna Stewart", ...}`). Names show only after a reader claims, in the Discord
alert and on the admin page, so the reveal in each issue stays a surprise. They are kept out
of this public repo.

## Testing

Open the `TEST` link from a test email (or with your own subscription id as `sid`), claim it,
check Discord and the admin page, then press **Reopen** on `TEST`. Beehiiv test sends may not
fill `{{api_subscription_id}}`; if the page says "open this from your email", paste your own
subscription id (Beehiiv > Subscribers > you, the `sub_…` id) after `?sid=`.
