import { expect, it } from "vitest";
import { TurnPlan } from "../src/continuation.js";
import { withStaffLine } from "../src/turn-guard.js";

/*
 * "Stock updated by Northgate staff at <time>" is added by code to every reply about stock
 * that a bank's own get_stock returned this turn, on Blood Bridge and on Northgate's page.
 */

const ROWS = [
  { group: "O-", units: 6, earliestExpiry: "2026-12-27", updatedAt: "2026-12-18T11:56:00Z" },
  { group: "O+", units: 18, earliestExpiry: "2026-12-30", updatedAt: "2026-12-18T10:00:00Z" },
];
const read = (plan: TurnPlan, ok = true, rows: object[] = ROWS) =>
  plan.observe([
    {
      action: "http://localhost:8081/northgate_blood_centre#get_stock",
      status: "succeeded",
      result: (ok
        ? { ok: true, bank: { name: "Northgate Blood Centre" }, rows }
        : { ok: false, reason: "Couldn't reach Northgate's stock service." }) as never,
    },
  ]);

it("says the read time when no staff edit is recorded: untouched rows age by themselves", () => {
  const plan = new TurnPlan("Ask Northgate for compatible units");
  expect(plan.staffLine()).toBe("");
  read(plan);
  expect(plan.staffLine(new Date("2026-12-18T12:00:00Z"), "Asia/Kolkata")).toBe(
    "Stock as of 17:30",
  );
});

it("names staff only for a recorded staff edit, at that edit's time", () => {
  const plan = new TurnPlan("Ask Northgate for compatible units");
  read(plan, true, [{ ...ROWS[0]!, editedAt: "2026-12-18T11:56:00Z" }, ROWS[1]!]);
  expect(plan.staffLine(new Date("2026-12-18T12:00:00Z"), "Asia/Kolkata")).toBe(
    "Stock updated by Northgate staff at 17:26",
  );
});

it("is not given when the read failed", () => {
  const plan = new TurnPlan("Ask Northgate for compatible units");
  read(plan, false);
  expect(plan.staffLine()).toBe("");
});

it("is added once, whichever wording it has", () => {
  expect(withStaffLine("table\n\nStock as of 17:30.", "Stock as of 17:30")).toBe(
    "table\n\nStock as of 17:30.",
  );
});

it("is added to the ranking reply once, and never twice", () => {
  const line = "Stock updated by Northgate staff at 17:26";
  const ranked =
    "Northgate Blood Centre ranks first with 6 units of O− red cells, 35 minutes away. Exact match, full supply, fresh stock.";
  expect(withStaffLine(ranked, line)).toBe(`${ranked}\n\n${line}.`);
  expect(withStaffLine(withStaffLine(ranked, line), line)).toBe(`${ranked}\n\n${line}.`);
  // Already written by the stock table, or by a model.
  expect(withStaffLine(`table\n\n${line} on 18 Dec.`, line)).toBe(`table\n\n${line} on 18 Dec.`);
  expect(withStaffLine("No stock was read.", "")).toBe("No stock was read.");
});

it("goes before a widget block", () => {
  expect(
    withStaffLine("Text\n```cruse-ui\n{}\n```", "Stock updated by Northgate staff at 17:26"),
  ).toBe("Text\n\nStock updated by Northgate staff at 17:26.\n\n```cruse-ui\n{}\n```");
});
