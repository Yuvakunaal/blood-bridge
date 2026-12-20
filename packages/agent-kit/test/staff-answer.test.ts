import { it, expect } from "vitest";
import { supportedFigures } from "../src/staff-answer.js";
const result = { ok: true, units: 18, placed: "2026-12-19 11:25", reference: "NGH-AB1234" };
it("grounds numbers, times and whole references only in completed reads", () => {
  const receipts = [{ action: "list_holds", status: "succeeded", result }];
  expect(supportedFigures("NGH-AB1234, 18 units at 11:25", receipts)).toBe(true);
  for (const s of ["1234 units", "NGH-AB1235", "11:26", "19.5 units"])
    expect(supportedFigures(s, receipts)).toBe(false);
  expect(supportedFigures("18 units", [{ ...receipts[0]!, status: "cancelled" }])).toBe(false);
});
