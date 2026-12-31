-- Daily pack game: one binder per Tome subscription. Safe to run again.
CREATE TABLE IF NOT EXISTS binders (
  sub_id     TEXT PRIMARY KEY,      -- Beehiiv subscription id
  state      TEXT    NOT NULL,      -- the whole save as JSON (cards, streak, today's packs, past seasons)
  ver        INTEGER NOT NULL,      -- goes up by one with each save, so two devices can't overwrite each other
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

-- One counted round of each game per player per day. week is that week's Monday.
CREATE TABLE IF NOT EXISTS rounds (
  sub_id TEXT NOT NULL,
  game   TEXT NOT NULL,             -- hoop or book
  day    TEXT NOT NULL,
  week   TEXT NOT NULL,
  score  INTEGER NOT NULL,
  PRIMARY KEY (sub_id, game, day)
);
CREATE INDEX IF NOT EXISTS rounds_week ON rounds (week, game, sub_id, score);

-- Made-up names for the leaderboard.
CREATE TABLE IF NOT EXISTS nicks (sub_id TEXT PRIMARY KEY, nick TEXT NOT NULL UNIQUE);
