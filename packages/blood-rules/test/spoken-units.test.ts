import { expect, it } from "vitest";
import { readable, spokenUnits } from "../src/index.js";

it.each([
  ["0 units O+", 0],
  ["zero units please", 0],
  ["0", 0],
  ["shunya unit", 0],
  ["500 units of O neg by 6 pm", 500],
  ["1,000 units", 1000],
  ["make it 500", 500],
  ["I need 500", 500],
  ["500 chahiye", 500],
  ["2 units O- for bed 4, by 6 pm", 2],
  ["4u O neg ASAP", 4],
  ["2 O neg in 3 hours", 2],
  ["change 2 units to 3", 3],
  ["make it 3 units", 3],
  ["3 kar do", 3],
  ["do unit chahiye", 2],
  ["O+ wala blood chahiye, 2 unit, 3 ghante mein", 2],
  ["\u0968 \u092f\u0942\u0928\u093f\u091f", 2],
])("%s is %i, as written", (message, units) => {
  expect(spokenUnits(readable(message))).toEqual({ units });
});

it.each([
  "O+",
  "make it B+",
  "by 6 pm today",
  "change the time to 9 pm",
  "bed 4, urgent",
  "in 2 hours",
])("%s says nothing about units", (message) => expect(spokenUnits(message)).toBeUndefined());

it("a part unit, or two counts, is not settled by code", () => {
  expect(spokenUnits("2.5 units")).toEqual({ unclear: [2.5] });
  expect(spokenUnits("2 units or 3 units")).toEqual({ unclear: [2, 3] });
  expect(spokenUnits("one more unit")).toMatchObject({ relative: true });
});
