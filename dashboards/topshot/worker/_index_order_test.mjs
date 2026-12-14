// Offline check of how the index applies listing events.
// Run: node dashboards/topshot/worker/_index_order_test.mjs
import assert from "node:assert/strict";
import { orderEvents, applyEventsWithinBudget } from "./worker.js";

const ev = (h, tx, ix, extra = {}) => ({ blockHeight: h, txIndex: tx, eventIndex: ix, blockTimestamp: `t${h}`, ...extra });

// 1. A sale then a relist of the same Moment in one range: the relist must win.
{
  const available = [ev(10, 2, 0, { id: "relist" })];
  const completed = [ev(10, 1, 3, { id: "sale" })];
  const order = orderEvents(available, completed).map((e) => e.id);
  assert.deepEqual(order, ["sale", "relist"]);
  const listings = {};
  for (const e of orderEvents(available, completed)) {
    if (e.kind === "available") listings.m = e.id; else delete listings.m;
  }
  assert.equal(listings.m, "relist");
}

// 2. Budget runs out: stop only at a block boundary and report the last full block.
{
  const events = [ev(1, 0, 0), ev(1, 0, 1), ev(2, 0, 0), ev(2, 1, 0), ev(3, 0, 0)];
  const seen = [];
  const r = await applyEventsWithinBudget(events, 3, async (e) => { seen.push(e.blockHeight); return true; });
  // Budget 3 is reached inside block 2, so block 2 is finished and block 3 is left.
  assert.deepEqual(seen, [1, 1, 2, 2]);
  assert.equal(r.lastFullBlock, 2);
  assert.equal(r.lastTimestamp, "t2");
  assert.equal(r.stoppedEarly, true);
}

// 3. Events that don't count (other collections) don't use the budget.
{
  const events = [ev(1, 0, 0, { skip: true }), ev(2, 0, 0), ev(3, 0, 0)];
  const r = await applyEventsWithinBudget(events, 5, async (e) => !e.skip);
  assert.equal(r.processed, 2);
  assert.equal(r.lastFullBlock, 3);
  assert.equal(r.stoppedEarly, false);
}

// 4. Budget already spent: nothing applied, no block claimed.
{
  const r = await applyEventsWithinBudget([ev(5, 0, 0)], 0, async () => true);
  assert.equal(r.processed, 0);
  assert.equal(r.lastFullBlock, null);
  assert.equal(r.stoppedEarly, true);
}

console.log("index order tests pass");
