-- Three-game Chase chart data, one row, one column "data" (a JSON object).
-- Run with the Cloudflare D1 tool: database_id d38e62ae-d35e-4366-9fc1-bfbb4473bc92, params ["YYYY-MM-DD"] (the chart's end date, Central).
-- Window: 30 days back from the end date (31 daily points). Every line is rebased to 100 on the first day.
-- Pokémon  = the published Tome Chase Index (feed tcg.chase_index, newest snapshot on or before the end date).
-- Lorcana / One Piece = Tome estimates: the 50 highest-priced cards on day one among cards priced every day of the
--   window; each day, the average of price / day-one price with the five highest and five lowest ratios set aside.
WITH
s AS (SELECT body FROM feed_snapshots WHERE feed = 'tcg.chase_index' AND for_date <= ?1 ORDER BY for_date DESC LIMIT 1),
h AS (SELECT json_extract(j.value, '$.date') AS d, json_extract(j.value, '$.level') AS lv FROM s, json_each(s.body, '$.indexHistory') j),
pb AS (SELECT lv AS base FROM h WHERE d <= date(?1, '-30 days') ORDER BY d DESC LIMIT 1),
pw AS (SELECT lv AS wk FROM h WHERE d <= date(?1, '-7 days') ORDER BY d DESC LIMIT 1),
pe AS (SELECT d AS last_d, lv AS last_lv FROM h WHERE d <= ?1 ORDER BY d DESC LIMIT 1),
poke AS (SELECT d, round(100.0 * lv / base, 2) AS idx FROM h, pb WHERE d BETWEEN date(?1, '-30 days') AND ?1),
w AS (SELECT game, date, card_id, price FROM tcg_prices WHERE game IN ('disney-lorcana', 'one-piece-card-game') AND date BETWEEN date(?1, '-30 days') AND ?1),
fullc AS (SELECT game, card_id FROM w GROUP BY game, card_id HAVING COUNT(DISTINCT date) = 31),
base AS (SELECT w.game, w.card_id, w.price AS p0 FROM w JOIN fullc USING (game, card_id) WHERE w.date = date(?1, '-30 days')),
top AS (SELECT game, card_id, p0 FROM (SELECT game, card_id, p0, ROW_NUMBER() OVER (PARTITION BY game ORDER BY p0 DESC) rn FROM base) WHERE rn <= 50),
r AS (SELECT w.game, w.date, w.price / top.p0 AS ratio FROM w JOIN top USING (game, card_id)),
rk AS (SELECT game, date, ratio, ROW_NUMBER() OVER (PARTITION BY game, date ORDER BY ratio) rn, COUNT(*) OVER (PARTITION BY game, date) n FROM r),
est AS (SELECT game, date AS d, round(100.0 * AVG(ratio), 2) AS idx, MAX(n) AS cards FROM rk WHERE rn > 5 AND rn <= n - 5 GROUP BY game, date)
SELECT json_object(
  'end', ?1, 'start', date(?1, '-30 days'),
  'pokemon_last_date', (SELECT last_d FROM pe),
  'pokemon_level', (SELECT round(last_lv, 2) FROM pe),
  'pokemon_week_pct', (SELECT round(100.0 * (last_lv / wk - 1), 2) FROM pe, pw),
  'lorcana_cards', (SELECT MAX(cards) FROM est WHERE game = 'disney-lorcana'),
  'onepiece_cards', (SELECT MAX(cards) FROM est WHERE game = 'one-piece-card-game'),
  'pokemon', (SELECT json_group_array(json_array(d, idx)) FROM (SELECT * FROM poke ORDER BY d)),
  'lorcana', (SELECT json_group_array(json_array(d, idx)) FROM (SELECT d, idx FROM est WHERE game = 'disney-lorcana' ORDER BY d)),
  'onepiece', (SELECT json_group_array(json_array(d, idx)) FROM (SELECT d, idx FROM est WHERE game = 'one-piece-card-game' ORDER BY d))
) AS data
