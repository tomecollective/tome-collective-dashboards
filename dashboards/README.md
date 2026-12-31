# Dashboards

Dashboard names start with their tier and a dot separator: **Tome Edge · [Product]** or **Tome Vault · [Product]** (page titles and headers). Edge: NBA Top Shot Index, Fast Break. Vault: TCG Market Health, Set Tracker, Raw & Graded.

- **`fastbreak/`** — **Tome Analytics: Fast Break**. NBA Top Shot Fast Break dashboard and
  lineup optimizer. Tome Edge tier. Not yet built.
- **`gifts/`** — `tome-gifts` Worker: one-claim pages for the Tome Sports Issue 100
  countdown gifts (Dec 20–29, 2026). First subscriber to submit a Top Shot username claims
  each Moment; David is alerted and gifts it by hand. See `gifts/README.md`.
- **`daily-pack/`** — `tome-daily-pack` Worker: a free daily card pack game with one binder per Tome
  subscription. Unlisted test version. See `daily-pack/README.md`.
- **`tcg/`** — Multiple products live under this folder:
  - **Tome Vault: Raw & Graded** — Pokemon/Lorcana/One Piece raw and PSA 7-10 price reference.
    Tome Vault tier. Live in the tome-intelligence repo, data from `tome-proxy/`.
  - **Tome Analytics: Pokemon Chase Modern 50** — the chase-card index and chart. Tome Vault
    tier. **Prototype exists** — see `tcg/README.md` for status and setup steps.
  - Future, not yet scoped: **Tome Analytics: Pokemon Chase Vintage 50**, **Tome Analytics:
    Lorcana Chase 50**, **Tome Analytics: One Piece Chase 50**. Note: unlike Pokemon, Lorcana
    and One Piece don't currently support a Modern/Vintage split — neither game has a real
    out-of-print market the way Pokemon's WOTC era does, so any future index for those games
    would be a single "Chase 50," not a paired Modern/Vintage set.

This structure is intentionally flat under `tcg/` rather than one-folder-per-product, since
several of these share the same underlying JustTCG data source and Worker pattern.
