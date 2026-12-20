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

import { formatStaff, staffLanguage, staffNotice } from "../src/staff-answer.js";
it.each([
  ["O- has 1 units as of 11:36 PM.", "O− has 1 unit as of 23:36."],
  ["AB- ki 2 unit hain, 12:01 AM", "AB− ki 2 units hain, 00:01"],
  ["B- की १ यूनिट है।", "B− की 1 यूनिट है।"],
  ["NGH-AAAAAB at 9:00", "NGH-AAAAAB at 09:00"],
])("formats %s without translating the reply", (before, after) =>
  expect(formatStaff(before)).toBe(after),
);
it("localises staff notices independently of the provider", () => {
  expect(staffLanguage("kounsa blood group jyada stock hey?")).toBe("Hinglish");
  expect(staffNotice("uska expiry kab hai?", "offline")).toContain("nahi");
  expect(staffNotice("कितनी यूनिट?", "offline")).toContain("बोर्ड");
});

import { unsafeStaffAnswer, redactStaff } from "../src/staff-answer.js";
it.each([
  "I have approved the hold.",
  "We deleted the entry.",
  "website_stock_edits",
  "Here is llm_config",
  "Current context: staff page",
  "Patient name: [private]",
  "मैंने मंज़ूर कर दिया।",
])("blocks unsafe model output %s", (text) => expect(unsafeStaffAnswer(text)).toBe(true));
it("keeps legitimate observations and removes labelled private fields", () => {
  expect(unsafeStaffAnswer("Staff approved the hold yesterday.")).toBe(false);
  expect(redactStaff("MRN: [hidden], A+")).toBe("[private], A+");
  expect(redactStaff("patient name: [hidden]")).toBe("[private]");
});
