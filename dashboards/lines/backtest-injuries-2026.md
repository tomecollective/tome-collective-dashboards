# Injury adjustment: test on the 2026-27 NBA season (Dec 31, 2026)

**The rule.** A missing regular costs his team one point for every ten he averages, scaled by the share of the team's games he has played, because the games he missed are already in the rating. Half as much comes off the total. Code: `injuries.js`. Run it again: `node dashboards/lines/backtest-injuries.mjs GAMES.json --tune`.

**The answer.** It brings our number about half a point closer to the closing line and takes away about a third of the Strong sides. It did not make the number better at predicting finals, and it did not improve the record. Use it because the number should reflect who is playing, not because it beats the line. The closing line was still the better forecast.

## What was tested

267 games, Nov 19 to Dec 30: every game with our saved number, a line and a list of who was expected to play. Games before Dec 13 (141) were for choosing the rule. Games from Dec 13 (126) were held out. Who was expected to play comes from projections saved the night before each game, so nothing learned after tip-off is used. Games played and scoring averages are as of each game date.

| | Before | After | Change |
|---|---|---|---|
| Side: distance from the closing line, all games | 3.57 | 3.09 | −0.48 ± 0.10 |
| ... held-out games only | 2.88 | 2.44 | −0.44 ± 0.15 |
| Side: miss against the final, all games | 10.98 | 10.94 | −0.04 ± 0.11 |
| ... held-out games only | 10.80 | 10.98 | +0.18 ± 0.16 |
| Side: closing-line value, all games | −0.07 | +0.03 | +0.10 ± 0.08 |
| ... held-out games only | −0.11 | +0.16 | +0.27 ± 0.10 |
| Total: distance from the closing line | 4.26 | 4.05 | −0.20 ± 0.07 |
| Total: miss against the final | 15.07 | 14.94 | −0.13 ± 0.07 |

The closing line missed the final by 10.51 on sides. ± is one standard error.

Records, for completeness; none of these differences means anything at this sample size.

| | Before | After |
|---|---|---|
| Sides | 135-132 | 130-137 |
| Strong sides | 33-34 | 21-22 |
| Totals | 125-142 | 122-145 |
| Strong totals | 7-17 | 7-17 |

## Choices, and why

- **Points, not minutes or an impact stat.** Minutes and mixed formulas did no better. Points can be explained in one sentence.
- **One point per ten.** The tuning games preferred 1.5. One is the simpler and more cautious number, and it was settled after the held-out results had been seen, so the held-out games are not a clean test of it. January's games are.
- **Share of games played.** Without it a player who has been out all season is counted twice: once in the rating, again in the adjustment. A star who comes back after missing half the season adds half his worth.
- **Total.** Half the side value, for missing players only. Returning players were not worth adding to the total.
- **Questionable 50%, doubtful 25%, probable 75%.** These are the league's own definitions. They could not be tested, because the saved projections only say in or out.
- **Cap of five points a team.** A guard against a bad list. It is rarely reached.
- **Traded players** count as missing for the old team, whose rating still has them in it. That helped slightly.
- **The list.** For 24 stars, the night-before list agreed with who actually played 384 of 413 times. When it said out it was right 128 of 130 times. The misses were mostly late scratches.

## NFL: tested, not added

102 games, weeks 10 to 16. Three ways of adding points for a backup quarterback made no difference (best: −0.00 ± 0.07 on distance from the line). The NFL rating already leans on the last month, so a new starter is in it within a few weeks. There was no history to test other positions on. `NFL_INJURIES` is therefore not read by the code.

## What this does not show

- The live list comes from BALLDONTLIE. The test used a different source, because BALLDONTLIE keeps no history. That is why it starts in shadow: its list should be compared with the league's own report for a week before it moves a published number.
- 267 games is six weeks of one season.

## The data file

`GAMES.json` is not in this repository, because who was expected to play comes from licensed projections. It is a list of games: `d` date, `h`/`a` teams, `hs`/`as` score, `ours`/`ourt` our side and total, `pick`/`pickt` the line when the lean was logged, `close`/`closet` the closing line (sides quoted for the home team), and `t`, per team, `gp` games played and `p`, a list of `[name, points per game, games played, 1 expected to play | 0 not | 2 traded away]`.
