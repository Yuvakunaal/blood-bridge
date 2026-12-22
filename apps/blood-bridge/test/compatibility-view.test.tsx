// @vitest-environment jsdom
import type { BloodGroup } from "@bb/blood-rules";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CompatibilityView } from "../src/screens/CompatibilityView.js";

afterEach(cleanup);

it.each<[BloodGroup, string]>([
  ["O+", "An O+ patient can receive red cells from O+ and O−, in that order."],
  ["B+", "A B+ patient can receive red cells from B+, B−, O+ and O−, in that order."],
  [
    "A-",
    "An A− patient can receive red cells from A− and O−, in that order. Rh-negative patients get Rh-negative units only.",
  ],
  [
    "O-",
    "An O− patient can receive red cells only from O−. Rh-negative patients get Rh-negative units only.",
  ],
])("%s: the donor groups read as a sentence", (recipient, sentence) => {
  const { container } = render(<CompatibilityView recipient={recipient} preview={false} />);
  expect(container.querySelector("p")!.textContent).toBe(sentence);
  // The separators are in the sentence's own font, not the monospaced one.
  for (const group of container.querySelectorAll("p .num"))
    expect(group.textContent).toMatch(/^(?:AB|A|B|O)[+−]$/);
});
