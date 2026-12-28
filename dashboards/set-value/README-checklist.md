## Checklists (added Nov 2026)

Free for every reader. Card lists are static: `cards/<game>.json` is one bundle per game keyed by the JustTCG set id, built offline from public card databases (Pokémon: TCGdex, matched to JustTCG set names; 151 of 217 sets; promos, McDonald's sets and trainer kits have no public list). Each card carries number, name, rarity and the printings that exist for it (Normal, Reverse Holo, Holo, 1st Edition). Nothing about the checklist touches JustTCG or KV.

Progress is keyed by the Beehiiv subscription id the page already receives (`?sid=`), stored in D1 (`tome-checklists`, table `checklists`), with localStorage as the cache and fallback for readers who arrive without a sid. Newest `updated_at` wins across devices; the worker refuses more than one save per second per set and anything over 64 KB.

Rebuilding the bundle: `python3 gen.py` in the generator folder (fetches TCGdex per card, cached on disk), then `build_bundle.py`. Lorcana and One Piece bundles follow the same shape once a public source is wired (`cards/disney-lorcana.json`, `cards/one-piece-card-game.json`).

Nov 24, 2026 additions: Delta Reign (TCGdex `me06`; TCGdex had not published its printings yet, so they follow the Pitch Black pattern by rarity and should be regenerated once it does), both Radiant Collections (the RC cards of their parent sets), Base Set (Shadowless) (same 102 cards as Base Set), and One Piece Heroines Edition Vol. 2 (OPTCG `EB-05`). My First Battle and EX Battle Stadium joined the hidden list.

Dec 28, 2026: JustTCG now puts the set code in front of One Piece names and ids (`OP08: Two Legends`, `op08-two-legends-one-piece-card-game`), so no One Piece checklist matched its list. One Piece lists, saved progress and article links stay keyed by the id without the code; `listId()` in `index.html` and `bare_id()` in the generator take it off. Key new One Piece sets the same way. Added The Dominance of God (OPTCG `OP-18`, 125 cards).
