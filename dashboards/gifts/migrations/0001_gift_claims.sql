-- Issue 100 countdown gift claims (tome-gifts Worker). Safe to re-run.
-- One row per claimed Moment; the primary key is what makes the first claim win.
CREATE TABLE IF NOT EXISTS gift_claims (
  moment_id  TEXT PRIMARY KEY,          -- e.g. 91-A
  issue      INTEGER NOT NULL,
  tier       TEXT,
  username   TEXT NOT NULL,             -- Top Shot username the reader entered
  sub_id     TEXT NOT NULL,             -- Beehiiv subscription id (for David only)
  claimed_at TEXT NOT NULL,             -- ISO UTC
  notified   INTEGER NOT NULL DEFAULT 0,
  gifted_at  TEXT                       -- set when David marks it gifted
);

-- Per-reader limit: one row per (scope, reader). who = sub id, or 'u:' + lowercase username.
CREATE TABLE IF NOT EXISTS gift_claim_limits (
  scope     TEXT NOT NULL,              -- 'issue:91' or 'run'
  who       TEXT NOT NULL,
  moment_id TEXT NOT NULL,
  PRIMARY KEY (scope, who)
);

CREATE TABLE IF NOT EXISTS gift_claim_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  at        TEXT NOT NULL,
  moment_id TEXT NOT NULL,
  action    TEXT NOT NULL,              -- claimed | gifted | ungifted | reopened
  detail    TEXT
);
