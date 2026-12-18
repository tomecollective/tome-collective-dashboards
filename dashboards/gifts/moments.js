// The Issue 100 countdown gifts: 25 NBA and WNBA Top Shot Moments hidden in
// Tome Sports Issues 91 to 100 (Dec 20 to Dec 29, 2026), plus one TEST Moment
// that is always open so the claim flow can be tried before Issue 91.
//
// Each Moment opens at 12:00 a.m. Central on its issue date. Ids match the
// [[GIFT 91-A]] ... [[GIFT 100-C]] placeholders in the Issue 100 plan.
//
// This repo is public, so nothing here names a player or gives a link. The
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
