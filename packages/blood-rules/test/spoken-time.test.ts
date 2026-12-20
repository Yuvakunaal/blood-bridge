import { describe, expect, it } from "vitest";
import { namesEmergency, namesUrgency, resolveSpokenTime, timeText } from "../src/index.js";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-18T15:20:00+05:30"); // Fri 18 Dec, 15:20
const at = (local: string) => new Date(`${local}+05:30`).toISOString();
const resolve = (message: string, anchor?: string) => {
  const phrase = timeText(message);
  const r = phrase ? resolveSpokenTime(phrase, NOW, TZ, anchor) : undefined;
  return r && "at" in r ? r.at.toISOString() : r;
};

describe("the needed-by time, read by code", () => {
  it.each([
    ["1 unit O- by 6 AM today", at("2026-12-18T06:00:00")],
    ["pls arrange 3 bags B positive by 6pm today, urgent", at("2026-12-18T18:00:00")],
    ["OT case tomorrow 8am, 2 units A neg, routine", at("2026-12-19T08:00:00")],
    ["2 unit O negative chahiye kal subah 9 baje tak, urgent hai", at("2026-12-19T09:00:00")],
    ["2 untis o neg by 9 tonite urgnt", at("2026-12-18T21:00:00")],
    ["15 units O+ by tomorrow noon, routine", at("2026-12-19T12:00:00")],
    ["3 units O- needed in 47 hours, emergency", at("2026-12-20T14:20:00")],
    ["2 units A+ in 30 minutes, routine", at("2026-12-18T15:50:00")],
    ["make it tonight 10 pm", at("2026-12-18T22:00:00")],
    ["2 units O- by 21:30", at("2026-12-18T21:30:00")],
  ])("%s", (message, iso) => {
    expect(resolve(message)).toBe(iso);
  });

  it.each([
    "Need 2 units PRBC O-ve for pt in ER, stat",
    "GI bleed in casualty, 4u O neg ASAP",
    "NEED 2 UNITS O NEG NOW EMERGENCY",
  ])("%s means as soon as possible", (message) => {
    expect(resolve(message)).toEqual({ now: true });
  });

  it("a time with no AM or PM is not guessed", () => {
    expect(resolve("change the time to 9")).toBeUndefined();
    expect(resolve("2 units O neg by 9")).toBeUndefined();
  });

  it("a time with no day keeps the request's day", () => {
    expect(resolve("make it 10 pm", at("2026-12-20T14:30:00"))).toBe(at("2026-12-20T22:00:00"));
  });

  it("units, beds and ages are not read as times", () => {
    expect(timeText("2 units O- for bed 4")).toBeUndefined();
    expect(resolve("15 units, 6pm")).toBe(at("2026-12-18T18:00:00"));
  });

  it("knows when a message gives the urgency", () => {
    expect(namesUrgency("2 untis o neg by 9 tonite urgnt")).toBe(true);
    expect(namesUrgency("1 unit O- by 6 AM today")).toBe(false);
  });

  it('speed words alone name no urgency, and Emergency needs the word or "now"', () => {
    for (const said of ["O+ wala blood chahiye, 2 unit, jaldi", "2 units fast", "quickly please"]) {
      expect(namesUrgency(said), said).toBe(false);
      expect(namesEmergency(said), said).toBe(false);
    }
    expect(namesEmergency("make it emergency")).toBe(true);
    expect(namesEmergency("2 units O- stat")).toBe(true);
    expect(namesEmergency("this is urgent")).toBe(false);
  });
});

it('"tomorrow at 2:30 PM" keeps its PM', () => {
  expect(timeText("2 units O neg tomorrow at 2:30 PM, urgent")).toBe("tomorrow at 2:30 PM");
  expect(resolve("2 units O neg tomorrow at 2:30 PM, urgent")).toBe(at("2026-12-19T14:30:00"));
});

it("a weekday or date is left to the model, not moved to the next clock time", () => {
  expect(timeText("Emergency: 3 units O neg needed Sunday 11am")).toBe("Sunday 11am");
  expect(resolve("Emergency: 3 units O neg needed Sunday 11am")).toBeUndefined();
  expect(resolve("2 units by 20 Dec 9 pm")).toBeUndefined();
  expect(resolve("2 units by 20/12 21:00")).toBeUndefined();
});

describe("Hinglish needed-by times", () => {
  it.each([
    ["O+ wala blood chahiye, 2 unit, 3 ghante mein", "3 ghante mein", "2026-12-18T18:20:00"],
    ["2 ghante", "2 ghante", "2026-12-18T17:20:00"],
    ["1 ghante ke andar", "1 ghante ke andar", "2026-12-18T16:20:00"],
    ["do ghante mein chahiye", "do ghante mein", "2026-12-18T17:20:00"],
    ["aadhe ghante mein", "aadhe ghante mein", "2026-12-18T15:50:00"],
    ["45 minute mein", "45 minute mein", "2026-12-18T16:05:00"],
    ["aaj shaam 6 baje tak", "aaj shaam 6 baje", "2026-12-18T18:00:00"],
  ])('reads Hinglish %s as a needed-by time, like "within 3 hours"', (message, phrase, when) => {
    expect(timeText(message)).toBe(phrase);
    expect(resolve(message)).toBe(at(when));
  });

  it("a unit count is not a time", () => {
    expect(timeText("O+ wala blood chahiye, 2 unit, jaldi")).toBeUndefined();
  });
});
