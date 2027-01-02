// The Issue 100 countdown gifts: 25 NBA and WNBA Top Shot Moments hidden in
// Tome Sports Issues 91 to 100 (Dec 20 to Dec 29, 2026), plus one TEST Moment
// that is always open so the claim flow can be tried before Issue 91.
//
// Each Moment opens at 12:00 a.m. Central on its issue date. Ids match the
// [[GIFT 91-A]] ... [[GIFT 100-C]] placeholders in the Issue 100 plan.
//
// This repo is public, so nothing here gives a link, and no hidden Moment is named
// (the DAILY list at the bottom is the exception: those are named in the newsletter). The
// claim links carry a token derived from the GIFTS_LINK_SECRET secret (see
// worker.js), and player names come from the optional GIFT_LABELS secret.

export const MOMENTS = [
  { id: 'TEST', issue: 0, date: null, tier: 'Test' },

  { id: '91-A', issue: 91, date: '2026-12-20', tier: 'Common' },
  { id: '91-B', issue: 91, date: '2026-12-20', tier: 'Common' },
  { id: '91-C', issue: 91, date: '2026-12-20', tier: 'Common' },

  { id: '92-A', issue: 92, date: '2026-12-21', tier: 'Common' },
  { id: '92-B', issue: 92, date: '2026-12-21', tier: 'Common' },
  { id: '92-C', issue: 92, date: '2026-12-21', tier: 'Common' },

  { id: '93-A', issue: 93, date: '2026-12-22', tier: 'Common' },
  { id: '93-B', issue: 93, date: '2026-12-22', tier: 'Common' },
  { id: '93-C', issue: 93, date: '2026-12-22', tier: 'Common' },

  { id: '94-A', issue: 94, date: '2026-12-23', tier: 'Common' },
  { id: '94-B', issue: 94, date: '2026-12-23', tier: 'Common' },
  { id: '94-C', issue: 94, date: '2026-12-23', tier: 'Common' },

  { id: '95-A', issue: 95, date: '2026-12-24', tier: 'Rookie Debut' },
  { id: '95-B', issue: 95, date: '2026-12-24', tier: 'Common' },

  { id: '96-A', issue: 96, date: '2026-12-25', tier: 'Rookie Debut' },
  { id: '96-B', issue: 96, date: '2026-12-25', tier: 'Common' },

  { id: '97-A', issue: 97, date: '2026-12-26', tier: 'Rookie Debut' },
  { id: '97-B', issue: 97, date: '2026-12-26', tier: 'Common' },

  { id: '98-A', issue: 98, date: '2026-12-27', tier: 'Rare' },
  { id: '98-B', issue: 98, date: '2026-12-27', tier: 'Common' },

  { id: '99-A', issue: 99, date: '2026-12-28', tier: 'Rare' },
  { id: '99-B', issue: 99, date: '2026-12-28', tier: 'Common' },

  { id: '100-A', issue: 100, date: '2026-12-29', tier: 'Rare' },
  { id: '100-B', issue: 100, date: '2026-12-29', tier: 'Rare' },
  { id: '100-C', issue: 100, date: '2026-12-29', tier: 'Common' },
];

// Claims stop at 11:59 p.m. Central on this date (unclaimed links stay live
// until then, so late readers can still find them). Override with the
// GIFTS_CLOSE_DATE var.
export const DEFAULT_CLOSE_DATE = '2027-01-31';

// Carryover (David, Dec 21): any Moment from Issues 91 to 99 that nobody has
// claimed by the cutoff moves to Issue 100. Its old link stops working at the
// cutoff ("moved to Issue 100") and a second link for the same Moment, with its
// own token (id "R-91-A" and so on), opens with Issue 100. Both links share one
// claim row, keyed on the original id, so a Moment can only ever be claimed once.
// A carryover claim counts toward the Issue 100 limit (one per reader per issue),
// so every Moment in Issue 100 still goes to a different reader.
// Override the cutoff with the GIFTS_CARRYOVER_CUTOFF var (ISO time with offset).
export const CARRYOVER = {
  issue: 100,
  date: '2026-12-29',
  fromIssues: [91, 92, 93, 94, 95, 96, 97, 98, 99],
  cutoff: '2026-12-28T21:00:00-06:00',   // 9:00 p.m. Central, Monday Dec 28
  // Only these Moments move (David, Dec 28: "keep it to the 10 best moments -
  // rares and rookies. we can repurpose the leftovers in other giveaways.").
  // Every other Moment from Issues 91 to 99 still open at the cutoff is held:
  // its old link closes, it gets no Issue 100 link, and it stays unclaimed for
  // a later giveaway. Override with the GIFTS_CARRYOVER_IDS var (comma list).
  ids: ['95-A', '96-A', '97-A', '98-A', '99-A', '91-A', '92-A', '94-A', '93-B', '94-B'],
};

// Three Commons a day, named openly in the Fast Break section of Tome Sports (David,
// Dec 31: "can we use those claim links again? but make it clear"). These are the nine
// Moments held back from Issue 100. Each opens at midnight Central on its new date through
// its "R-" link (id "R-93-C"), and the old link stays closed. The claim row is still keyed on
// the original id, so a Moment can only be claimed once. Readers can claim one daily Moment
// per Central calendar day, and claims from earlier days or issues don't count against it.
//
// 99-A is the one Rare here. It opened with Issue 100 and nobody claimed it, so from Jan 2
// it is a daily Moment that anyone can claim (David, Jan 2: "it's fair game for anyone per
// day"). It keeps the same R- link.
export const DAILY = {
  '93-C': { issue: 102, date: '2026-12-31', label: 'Scottie Barnes, #2375/4000' },
  '92-C': { issue: 102, date: '2026-12-31', label: 'Tyler Herro, #2223/4000' },
  '96-B': { issue: 102, date: '2026-12-31', label: 'Sabrina Ionescu, #367/4000' },

  '92-B': { issue: 103, date: '2027-01-01', label: 'Pascal Siakam, #3478/4000' },
  '94-C': { issue: 103, date: '2027-01-01', label: 'Josh Giddey, #168/4000' },
  '97-B': { issue: 103, date: '2027-01-01', label: 'Gabby Williams, #658/4000' },

  '99-B': { issue: 104, date: '2027-01-02', label: 'Jalen Duren, #1186/4000' },
  '98-B': { issue: 104, date: '2027-01-02', label: 'Jeremiah Fears, #1992/4000' },
  '95-B': { issue: 104, date: '2027-01-02', label: 'Marina Mabrey, #3305/4000' },
  '99-A': { issue: 104, date: '2027-01-02', label: 'Brandon Miller, #184/249' },
};
