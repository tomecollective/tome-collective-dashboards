-- Sharing a score or a card, and the friend pack. Safe to run again. Nothing in the other tables changes.
-- One row per shared thing. code is the public part; sub_id never leaves this table, and is empty for someone who isn't logged in.
CREATE TABLE IF NOT EXISTS shares (
  code    TEXT PRIMARY KEY,
  sub_id  TEXT,
  item    TEXT NOT NULL UNIQUE,  -- who and what, so sharing the same thing again gives the same link
  data    TEXT NOT NULL,         -- what the picture shows, as JSON
  made_at TEXT NOT NULL
);

-- New binders that came from a reader's link. week and paid_at are filled in when both players get their pack.
CREATE TABLE IF NOT EXISTS friends (
  friend_id TEXT PRIMARY KEY,    -- the new binder
  sub_id    TEXT NOT NULL,       -- whose link it was
  code      TEXT NOT NULL,
  week      TEXT,                -- that week's Monday
  paid_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS friends_once_a_week ON friends (sub_id, week);
