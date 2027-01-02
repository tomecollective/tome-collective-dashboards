-- Survival, the daily challenge: each player's best try of each day. stage is how far they got: one more than the last stage they cleared.
-- at is when that score came in, in milliseconds, for ties. Safe to run again. Nothing in the other tables changes.
CREATE TABLE IF NOT EXISTS survival (
  sub_id TEXT NOT NULL,
  day    TEXT NOT NULL,
  stage  INTEGER NOT NULL,
  score  INTEGER NOT NULL,
  at     INTEGER NOT NULL,
  PRIMARY KEY (sub_id, day)
);
CREATE INDEX IF NOT EXISTS survival_by_day ON survival (day, stage, score);
-- How long rounds last, as daily totals with no player ids. kind: clock, or survival, where each stage is a row of its own. step: overtimes for clock, the stage for survival.
CREATE TABLE IF NOT EXISTS totals (
  day     TEXT NOT NULL,
  kind    TEXT NOT NULL,
  step    INTEGER NOT NULL,
  rounds  INTEGER NOT NULL,
  seconds INTEGER NOT NULL,
  points  INTEGER NOT NULL,
  PRIMARY KEY (day, kind, step)
);
