// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  installPlainActivity,
  plainLine,
  plainReason,
  seconds,
  startWaiting,
  stepTimes,
  waitedBetween,
} from "../src/plain-activity.js";

afterEach(() => vi.restoreAllMocks());

it("says durations in seconds", () => {
  expect([12, 79, 1449, 12_345, 59_949, 80_000].map(seconds)).toEqual([
    "0.1 s",
    "0.1 s",
    "1.4 s",
    "12.3 s",
    "59.9 s",
    "1 min 20 s",
  ]);
});

it("drops the runtime's instructions to the model", () => {
  expect(
    plainReason(
      "Hillview Blood Centre: The user declined to contact localhost:8083. Proceed without it and note that to the user.",
    ),
  ).toBe("Hillview Blood Centre: You declined contact, so nothing was sent.");
  expect(
    plainReason(
      "Skipped Riverside: the 90-second query deadline was reached. Continue with available results and do not retry it.",
    ),
  ).toBe("Skipped Riverside: the 90-second query deadline was reached.");
  // The log cuts a result at 80 characters, sometimes inside the instruction.
  expect(
    plainReason("The user declined to contact localhost:8083. Proceed without it and note that"),
  ).toBe("You declined contact, so nothing was sent.");
  // A real error keeps its detail.
  expect(plainReason("Riverside Blood Bank: HTTP 503 from http://localhost:8082/x")).toBe(
    "Riverside Blood Bank: HTTP 503 from http://localhost:8082/x",
  );
});

it("names agents and tools in the runtime's own map and log", async () => {
  expect(plainLine("bridge_desk · 23ms")).toBe("Hospital desk · 0.1 s");
  const mount = document.createElement("div");
  mount.innerHTML = '<div class="ns-msg">bridge_desk 5ms</div>';
  installPlainActivity(mount);
  const map = document.createElement("div");
  map.innerHTML =
    '<div class="ns-tbox"><span>request_signoff</span></div><div class="ns-line"><span>TOOL</span>website_draft_request <span>· 2400ms</span></div>';
  mount.append(map);
  await Promise.resolve();
  expect(map.textContent).toBe("Doctor reviewTOOLDraft request · 2.4 s");
  // The chat itself is never reworded.
  expect(mount.querySelector(".ns-msg")!.textContent).toBe("bridge_desk 5ms");
});

it("separates time spent waiting for the visitor from the step's own time", () => {
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const card = startWaiting();
  now = 3000;
  // Two cards open at once are one wait.
  const other = startWaiting();
  now = 5000;
  card();
  now = 6000;
  other();
  expect(waitedBetween(0, 10_000)).toBe(5000);
  expect(waitedBetween(2000, 4000)).toBe(2000);
  expect(stepTimes({ startedAt: 500, durationMs: 7000 })).toEqual({
    work: "2.0 s",
    waiting: "5.0 s",
  });
  expect(stepTimes({ startedAt: 7000, durationMs: 1500 })).toEqual({
    work: "1.5 s",
    waiting: null,
  });
  expect(stepTimes({ startedAt: 7000 })).toEqual({ work: null, waiting: null });
});

it("never charges one bank's step for another bank's card", () => {
  let now = 20_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const card = startWaiting();
  now = 24_000;
  card();
  const step = { startedAt: 20_500, durationMs: 2000 };
  expect(stepTimes(step, { atBank: true })).toEqual({ work: "2.0 s", waiting: null });
  // A call to a bank waits until its own consent let it through, whatever else is open.
  expect(stepTimes(step, { contact: 21_000 })).toEqual({ work: "1.5 s", waiting: "0.5 s" });
  // The bank's own window does wait for the visitor.
  now = 30_000;
  const window = startWaiting(true);
  now = 33_000;
  window();
  expect(stepTimes({ startedAt: 29_000, durationMs: 5000 }, { atBank: true })).toEqual({
    work: "2.0 s",
    waiting: "3.0 s",
  });
});
