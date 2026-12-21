import { expect, it } from "vitest";
import { allocationRows } from "../src/screens/AllocationBar.js";
import type { DeskHold } from "../src/desk/store.js";

const hold: DeskHold = {
  bankId: "riverside",
  bankName: "Riverside Blood Bank",
  reference: "RVH-000001",
  group: "O-",
  units: 8,
  neededBy: "2026-12-18T12:00:00Z",
  status: "pending",
  reason: null,
  placedAt: "2026-12-18T10:00:00Z",
  checkedAt: "2026-12-18T10:00:00Z",
  decidedAt: null,
};
const split = [
  { bankId: "riverside", units: 8 },
  { bankId: "northgate", units: 1 },
];

it("keeps the proposed split separate from pending and approved receipts", () => {
  expect(allocationRows([], split)).toMatchObject([
    { proposed: 1, pending: 0, approved: 0 },
    { proposed: 8, pending: 0, approved: 0 },
  ]);
  expect(allocationRows([hold], split)).toMatchObject([
    { proposed: 1 },
    { proposed: 0, pending: 8, approved: 0 },
  ]);
  expect(allocationRows([hold, { ...hold, status: "approved" }], split)).toMatchObject([
    { proposed: 1 },
    { proposed: 0, pending: 0, approved: 8 },
  ]);
});

it.each(["rejected", "expired"] as const)(
  "releases %s units while retaining other lines once",
  (status) => {
    const mixed: DeskHold = {
      ...hold,
      group: "A+",
      lines: [
        { reference: hold.reference, units: 2, group: "A+", status },
        { reference: "RVH-000002", units: 3, group: "O+", status: "approved" },
        { reference: "RVH-000003", units: 3, group: "O-", status: "pending" },
      ],
    };
    expect(allocationRows([mixed, mixed], [])).toMatchObject([
      { approved: 3, pending: 3, proposed: 0 },
    ]);
    expect(allocationRows([{ ...hold, status }], [])).toMatchObject([
      { approved: 0, pending: 0, proposed: 0 },
    ]);
  },
);
