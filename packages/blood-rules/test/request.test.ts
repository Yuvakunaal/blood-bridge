import { describe, expect, it } from "vitest";
import { MAX_UNITS, validateRequest, type RequestInput } from "../src/index.js";

const NOW = new Date("2026-12-18T08:00:00Z"); // 13:30 IST
const VALID: RequestInput = { group: "O neg", units: 2, neededBy: "2026-12-18T14:30:00+05:30" };

function problemsOf(input: RequestInput) {
  const result = validateRequest(input, NOW);
  return result.ok ? [] : result.problems;
}

describe("a valid request", () => {
  it("is normalised: group, red cells by default, units, needed-by in UTC", () => {
    expect(validateRequest(VALID, NOW)).toEqual({
      ok: true,
      request: {
        recipient: "O-",
        component: "red_cells",
        units: 2,
        neededBy: "2026-12-18T09:00:00.000Z",
      },
    });
  });

  it.each([1, MAX_UNITS, "3", " 4 "])("accepts %j units", (units) => {
    expect(validateRequest({ ...VALID, units }, NOW).ok).toBe(true);
  });

  it.each(["red cells", "PRBC", "PCV", "packed red cells", "Red Blood Cells", "RBC"])(
    "accepts component %j as red cells",
    (component) => {
      expect(validateRequest({ ...VALID, component }, NOW)).toMatchObject({
        ok: true,
        request: { component: "red_cells" },
      });
    },
  );
});

describe("section 12.1 refusals", () => {
  it("blood group missing or unreadable: asks for it", () => {
    expect(problemsOf({ ...VALID, group: undefined })).toMatchObject([
      { field: "group", code: "missing" },
    ]);
    expect(problemsOf({ ...VALID, group: "xyz" })).toMatchObject([
      { field: "group", code: "unknown" },
    ]);
  });

  it("unknown group (C+, Bombay): refused", () => {
    expect(problemsOf({ ...VALID, group: "C+" })).toMatchObject([
      { field: "group", code: "unknown" },
    ]);
    expect(problemsOf({ ...VALID, group: "Bombay" })).toMatchObject([
      { field: "group", code: "rare" },
    ]);
  });

  it.each([
    [undefined, "missing"],
    ["", "missing"],
    [0, "too_few"],
    [-1, "too_few"],
    [2.5, "not_a_number"],
    [Number.NaN, "not_a_number"],
    ["two", "not_a_number"],
    ["2 units", "not_a_number"],
  ])("units %j: asks again (%s)", (units, code) => {
    expect(problemsOf({ ...VALID, units })).toMatchObject([{ field: "units", code }]);
  });

  it.each([MAX_UNITS + 1, 40])("%j units: refused with a message to call the bank", (units) => {
    expect(problemsOf({ ...VALID, units })).toMatchObject([
      {
        field: "units",
        code: "too_many",
        question: expect.stringContaining("call the blood banks directly"),
      },
    ]);
  });

  it.each(["plasma", "FFP", "platelets", "SDP", "cryo", "whole blood"])(
    "component %j: only red cells are supported",
    (component) => {
      expect(problemsOf({ ...VALID, component })).toMatchObject([
        {
          field: "component",
          code: "unsupported",
          reason: expect.stringContaining("red cell units only"),
        },
      ]);
    },
  );

  it("an unrecognised component is asked about, not assumed", () => {
    expect(problemsOf({ ...VALID, component: "blue cells" })).toMatchObject([
      { field: "component", code: "unknown" },
    ]);
  });

  it.each([
    [undefined, "missing"],
    ["2:30 PM", "unclear"],
    ["tomorrow", "unclear"],
    ["2026-12-18", "unclear"],
    ["2026-12-18T14:30:00", "unclear"], // no time zone
    ["2026-13-40T14:30:00Z", "unclear"],
    ["2026-12-18T07:00:00Z", "passed"],
    ["2026-12-18T08:00:00Z", "passed"], // exactly now
  ])("needed-by %j: asks for a clear time (%s)", (neededBy, code) => {
    expect(problemsOf({ ...VALID, neededBy })).toMatchObject([{ field: "neededBy", code }]);
  });

  it("reports every problem at once, and saves nothing", () => {
    const result = validateRequest(
      { group: "C+", units: 0, component: "plasma", neededBy: "soon" },
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.problems.map((p) => p.field)).toEqual([
      "group",
      "units",
      "component",
      "neededBy",
    ]);
  });
});
