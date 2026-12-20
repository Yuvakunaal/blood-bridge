import { expect, it } from "vitest";
import { progressText } from "../src/progress.js";
it("never exposes operation names in the status line", () => {
  const event = { phase: "start", kind: "tool" };
  expect(progressText({ ...event, tool: "website_draft_request" })).toBe("Drafting the request");
  expect(progressText({ ...event, tool: "northgate_blood_centre" })).toBe(
    "Asking Northgate for stock",
  );
  expect(progressText({ ...event, tool: "unrecognised_tool" })).toBe("Checking the request");
  expect(progressText({ ...event, phase: "end" })).toBe("Writing the reply");
  expect(progressText({ kind: "run", phase: "end" })).toBe("");
});

it("names the configured staff bank while the agent and stock tool run", () => {
  const bank = { shortName: "Sample", agentName: "sample_desk" };
  for (const event of [
    { kind: "agent", agent: bank.agentName },
    { kind: "tool", tool: "website_get_stock" },
  ]) {
    expect(progressText({ ...event, phase: "start" }, bank)).toBe("Checking Sample stock");
  }
});
