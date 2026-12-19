import { describe, expect, it } from "vitest";
import { BLOOD_GROUPS, formatGroup, normalizeBloodGroup } from "../src/index.js";

describe("normalising what people type (section 10.2)", () => {
  it.each([
    // The examples in section 10.2: all become O-.
    ["O neg", "O-"],
    ["O-ve", "O-"],
    ["O negative", "O-"],
    ["o−", "O-"],
    ["O minus", "O-"],
    // Section 12.1 examples.
    ["O+ve", "O+"],
    ["B negative", "B-"],
    // Other common spellings.
    ["AB+", "AB+"],
    ["ab pos", "AB+"],
    ["A Rh positive", "A+"],
    ["A RhD negative", "A-"],
    ["A rh-negative", "A-"],
    ["b +", "B+"],
    ["O–", "O-"], // en dash
    ["Group O negative", "O-"],
    ["blood group: AB-ve", "AB-"],
    ["o positive.", "O+"],
    ["ＡＢ＋", "AB+"], // full-width AB+
    ["  a   plus ", "A+"],
    ["AB (+)", "AB+"],
    ["B ve-", "B-"],
  ])("%j -> %s", (input, expected) => {
    expect(normalizeBloodGroup(input)).toEqual({ ok: true, group: expected });
  });

  it("every standard group, as stored and as displayed, reads back as itself", () => {
    for (const group of BLOOD_GROUPS) {
      expect(normalizeBloodGroup(group)).toEqual({ ok: true, group });
      expect(normalizeBloodGroup(formatGroup(group))).toEqual({ ok: true, group });
    }
  });
});

describe("refusals: never guessed, always a question back (sections 10.2 and 12.1)", () => {
  it.each([
    ["C+", "unknown"],
    ["Bombay", "rare"],
    ["Bombay group", "rare"],
    ["Oh", "rare"],
    ["hh", "rare"],
    ["para-Bombay", "rare"],
    ["", "missing"],
    ["   ", "missing"],
    ["AB", "missing_rh"],
    ["O", "missing_rh"],
    ["b group", "unknown"],
    ["0+", "ambiguous"],
    ["0 negative", "ambiguous"],
    ["A2B+", "unknown"],
    ["A1+", "unknown"],
    ["AB+-", "unknown"],
    ["O+ve O-ve", "unknown"],
    ["o pos neg", "unknown"],
    ["positive", "unknown"],
    ["+", "unknown"],
    ["D+", "unknown"],
    ["ba+", "unknown"],
    ["obsolete", "unknown"],
    ["O".padEnd(60, " +"), "unknown"],
  ])("%j is refused as %s", (input, code) => {
    const result = normalizeBloodGroup(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe(code);
      expect(result.reason.length).toBeGreaterThan(0);
      expect(result.question.length).toBeGreaterThan(0);
    }
  });

  it.each([undefined, null, 42, {}, ["O-"]])("a non-string (%j) is refused as missing", (input) => {
    expect(normalizeBloodGroup(input)).toMatchObject({ ok: false, code: "missing" });
  });

  it("asks about the Rh sign by name", () => {
    expect(normalizeBloodGroup("AB")).toMatchObject({
      question: "Is it AB positive (AB+) or AB negative (AB−)?",
    });
  });

  it("points rare groups to the bank directly", () => {
    expect(normalizeBloodGroup("Bombay")).toMatchObject({
      question: expect.stringContaining("contact a blood bank directly"),
    });
  });
});
