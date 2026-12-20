import { expect, it } from "vitest";
import { approvalFacts, stockFacts, holdReport } from "../src/agent/board-facts.js";
import type { ApiHold, ApiStockRow } from "../src/bank/api.js";
const now = "2026-12-18T18:45:00Z";
const row: ApiStockRow = {
  group: "A+",
  units: 4,
  held: 1,
  updatedAt: now,
  editedAt: null,
  unitIds: [],
  earliestExpiry: "2026-12-21",
};
it("uses available units for sufficiency, keeps ties and excludes empty groups from expiry", () => {
  const facts = stockFacts(
    [
      row,
      { ...row, group: "O+" },
      { ...row, group: "B-", units: 0, held: 0, earliestExpiry: null },
    ],
    now,
    4,
  );
  expect(facts).toMatchObject({
    totalUnits: 8,
    totalFree: 6,
    most: ["A+", "O+"],
    least: ["B−"],
    firstExpiry: ["A+", "O+"],
  });
  expect(facts.rows[0]).toMatchObject({
    enough: false,
    shortBy: 1,
    daysToExpiry: 2,
    updatedAt: "2026-12-19 00:15",
  });
});
const hold: ApiHold = {
  group: "B-",
  units: 1,
  status: "approved",
  reference: "NGH-AAAAAB",
  requestRef: "BB-AAAAAB",
  reason: null,
  unitIds: [],
  createdAt: "2026-12-18T18:15:00Z",
  decidedAt: now,
  neededBy: now,
};
it("separates placements from decisions across IST midnight and excludes expiry", () => {
  const rows = [hold, { ...hold, status: "expired" as const, decidedAt: "2026-12-18T18:46:00Z" }];
  expect(holdReport(rows, { day: "today" }, new Date(now)).count).toBe(0);
  expect(
    holdReport(rows, { day: "yesterday", group: "B−", status: "approved" }, new Date(now)).count,
  ).toBe(1);
  expect(holdReport(rows, { day: "today", event: "decision" }, new Date(now))).toMatchObject({
    decisions: 1,
    latestDecision: { status: "approved", decided: "2026-12-19 00:15" },
  });
});

it("projects a low balance and flags competing holds without changing the row", () => {
  const stock = { ...row, units: 5, held: 6 };
  const pending = {
    ...hold,
    group: stock.group,
    status: "pending" as const,
    decidedAt: null,
    neededBy: "2026-12-22T11:00:00Z",
    units: 2,
  };
  expect(approvalFacts(stock, pending, now)).toMatchObject({
    statusBefore: "Available",
    after: 3,
    statusAfter: "Low stock",
    otherPending: 4,
    otherHoldsAtRisk: true,
    checkExpiry: true,
  });
  expect(approvalFacts(stock, { ...pending, units: 7 }, now)).toMatchObject({
    after: null,
    sufficient: false,
    shortBy: 2,
    statusAfter: null,
  });
  expect(stock.units).toBe(5);
  expect(stockFacts([stock], now)).toMatchObject({ expiryWithinTwoDays: ["A+"], lowOrEmpty: [] });
});

it("keeps hold quantities distinct from the board total in a joint shift summary", () => {
  const shift = { ...stockFacts([row], now), ...holdReport([hold], {}, new Date(now)) };
  expect(shift.totalUnits).toBe(4);
  expect(shift.unitsOnMatchingHolds).toBe(1);
});
it("orders decisions by decision time rather than placement, ignoring outstanding holds", () => {
  const latest = {
    ...hold,
    reference: "NGH-AAAAAZ",
    createdAt: "2026-12-15T08:00:00Z",
    decidedAt: "2026-12-18T19:12:00Z",
  };
  const pending = { ...hold, status: "pending" as const, decidedAt: null };
  const report = holdReport([hold, latest, pending], { event: "decision" }, new Date(now));
  expect(report.count).toBe(2);
  expect(report.holds[0]?.reference).toBe(latest.reference);
  expect(report.latestPlaced?.reference).toBe(hold.reference);
});
