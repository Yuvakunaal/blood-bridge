import { describe, expect, it } from "vitest";
import {
  BLOOD_GROUPS,
  donorsFor,
  isCompatible,
  preferenceIndex,
  withArticle,
  type BloodGroup,
} from "../src/index.js";

/*
 * Independent red-cell compatibility matrix, typed by hand from the ABO and RhD rules:
 * a donor's red cells may go to a patient whose plasma has no antibody against them.
 * Rows are the patient, columns the donor. 1 = compatible, 0 = not.
 * It deliberately does not read anything from src/compatibility.ts.
 */
const DONOR_COLUMNS = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"] as const;

// prettier-ignore
const MATRIX: Record<string, readonly (0 | 1)[]> = {
  //        O-  O+  A-  A+  B-  B+  AB- AB+
  "O-":  [  1,  0,  0,  0,  0,  0,  0,  0 ],
  "O+":  [  1,  1,  0,  0,  0,  0,  0,  0 ],
  "A-":  [  1,  0,  1,  0,  0,  0,  0,  0 ],
  "A+":  [  1,  1,  1,  1,  0,  0,  0,  0 ],
  "B-":  [  1,  0,  0,  0,  1,  0,  0,  0 ],
  "B+":  [  1,  1,  0,  0,  1,  1,  0,  0 ],
  "AB-": [  1,  0,  1,  0,  1,  0,  1,  0 ],
  "AB+": [  1,  1,  1,  1,  1,  1,  1,  1 ],
};

/* Preference order from docs/blood_bridge.md section 10.1, typed again here. */
const PREFERENCE: Record<string, readonly string[]> = {
  "O-": ["O-"],
  "O+": ["O+", "O-"],
  "A-": ["A-", "O-"],
  "A+": ["A+", "A-", "O+", "O-"],
  "B-": ["B-", "O-"],
  "B+": ["B+", "B-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"],
  "AB+": ["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"],
};

const PAIRS = Object.entries(MATRIX).flatMap(([recipient, row]) =>
  DONOR_COLUMNS.map((donor, column) => ({
    recipient: recipient as BloodGroup,
    donor: donor as BloodGroup,
    compatible: row[column] === 1,
  })),
);

describe("red-cell compatibility, all 64 patient and donor pairs", () => {
  it("the matrix covers exactly the 8 standard groups on both axes", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...BLOOD_GROUPS].sort());
    expect([...DONOR_COLUMNS].sort()).toEqual([...BLOOD_GROUPS].sort());
    expect(PAIRS).toHaveLength(64);
    expect(PAIRS.filter((p) => p.compatible)).toHaveLength(27);
  });

  it.each(PAIRS)(
    "$recipient patient, $donor donor: compatible = $compatible",
    ({ recipient, donor, compatible }) => {
      expect(isCompatible(recipient, donor)).toBe(compatible);
      expect(preferenceIndex(recipient, donor) >= 0).toBe(compatible);
      expect(donorsFor(recipient).includes(donor)).toBe(compatible);
    },
  );
});

describe("preference order (section 10.1)", () => {
  it.each(Object.entries(PREFERENCE))(
    "%s patient gets donors in order %j",
    (recipient, expected) => {
      expect(donorsFor(recipient as BloodGroup)).toEqual(expected);
    },
  );

  it("every list starts with the patient's own group", () => {
    for (const group of BLOOD_GROUPS) {
      expect(donorsFor(group)[0]).toBe(group);
      expect(preferenceIndex(group, group)).toBe(0);
    }
  });

  it("the table cannot be changed by a caller", () => {
    const list = donorsFor("O+") as BloodGroup[];
    expect(() => list.push("A+")).toThrow();
    expect(isCompatible("O+", "A+")).toBe(false);
  });
});

describe("withArticle", () => {
  it.each([
    ["A+", "an A+"],
    ["O-", "an O−"],
    ["B-", "a B−"],
    ["AB+", "an AB+"],
  ] as const)("%s -> %s", (group, expected) => {
    expect(withArticle(group)).toBe(expected);
  });
});
