-- Daily pack game: one binder per Tome subscription. Safe to run again.
CREATE TABLE IF NOT EXISTS binders (
  sub_id     TEXT PRIMARY KEY,      -- Beehiiv subscription id
  state      TEXT    NOT NULL,      -- the whole save as JSON (cards, streak, today's packs, past seasons)
  ver        INTEGER NOT NULL,      -- goes up by one with each save, so two devices can't overwrite each other
  created_at TEXT    NOT NULL,
  updated_at TEXT    NOT NULL
);

-- Each player's best score of each day. week is that week's Monday.
CREATE TABLE IF NOT EXISTS rounds (
  sub_id TEXT NOT NULL,
  day    TEXT NOT NULL,
  week   TEXT NOT NULL,
  score  INTEGER NOT NULL,
  PRIMARY KEY (sub_id, day)
);
CREATE INDEX IF NOT EXISTS rounds_by_week ON rounds (week, score);

-- Made-up names for the leaderboard.
CREATE TABLE IF NOT EXISTS nicks (sub_id TEXT PRIMARY KEY, nick TEXT NOT NULL UNIQUE);

-- Who can gift packs. Add a row by hand; the site has no way to change this table.
CREATE TABLE IF NOT EXISTS admins (sub_id TEXT PRIMARY KEY);

-- Packs sent as gifts. sub_id is one reader, or * for everyone who has a binder when it's sent.
CREATE TABLE IF NOT EXISTS gifts (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  sub_id  TEXT    NOT NULL,
  packs   INTEGER NOT NULL,        -- bonus packs of five cards
  tales   INTEGER NOT NULL,        -- Storybook packs of one card
  rid     TEXT    NOT NULL UNIQUE, -- one per press of Send, so a repeat sends nothing
  sent_at TEXT    NOT NULL
);
