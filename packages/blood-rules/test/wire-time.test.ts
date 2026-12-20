import { describe, expect, it } from "vitest";
import { parseWireTime, wireTime } from "../src/wire-time.js";

describe("needed-by times in messages to banks", () => {
  const now = new Date("2026-12-20T08:00:00Z"); // 13:30 in Kolkata
  it.each([
    ["2026-12-20T16:00:37.418Z", "today 21:30:37.418, 20 Dec 2026 (UTC+05:30)"],
    ["2026-12-20T11:13:00.000Z", "today 16:43, 20 Dec 2026 (UTC+05:30)"],
    ["2026-12-20T20:00:00.000Z", "tomorrow 01:30, 21 Dec 2026 (UTC+05:30)"],
    ["2026-12-23T03:30:00.000Z", "Wed 09:00, 23 Dec 2026 (UTC+05:30)"],
  ])("%s reads as local time, %s", (iso, text) => {
    expect(wireTime(iso, now, "Asia/Kolkata")).toBe(text);
    // The text still carries the exact instant.
    expect(parseWireTime(text)).toBe(iso);
  });
  it("in UTC, the offset is +00:00", () => {
    const text = wireTime("2026-12-20T11:13:00.000Z", now, "UTC");
    expect(text).toBe("today 11:13, 20 Dec 2026 (UTC+00:00)");
    expect(parseWireTime(text)).toBe("2026-12-20T11:13:00.000Z");
  });
  it("an ISO time is kept, and anything else is not a time", () => {
    expect(parseWireTime("2026-12-19T23:00:00+05:30")).toBe("2026-12-19T23:00:00+05:30");
    expect(parseWireTime("today 16:43")).toBeUndefined();
    expect(parseWireTime("soon")).toBeUndefined();
  });
});
