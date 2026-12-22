import { describe, expect, it } from "vitest";
import {
  namesEmergency,
  namesUrgency,
  readable,
  resolveSpokenTime,
  timeText,
} from "../src/index.js";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-18T15:20:00+05:30"); // Fri 18 Dec, 15:20
const at = (local: string) => new Date(`${local}+05:30`).toISOString();
const resolve = (message: string, anchor?: string) => {
  const phrase = timeText(message);
  const r = phrase ? resolveSpokenTime(phrase, NOW, TZ, anchor) : undefined;
  return r && "at" in r ? r.at.toISOString() : r;
};

describe("the needed-by time, read by code", () => {
  it("marks a passed time with no day, and never one with a day of its own", () => {
    const spoken = (text: string, anchor?: string) => resolveSpokenTime(text, NOW, TZ, anchor);
    const rolled = { at: new Date(at("2026-12-19T14:00:00")), rolled: true };
    expect(spoken("2 PM")).toEqual(rolled);
    expect(spoken("dopahar 2 baje")).toEqual(rolled);
    // Changing the time of a request for today: the same question, not a refusal.
    expect(spoken("2 PM", at("2026-12-18T18:00:00"))).toEqual(rolled);
    // A request for another day keeps that day.
    expect(spoken("2 PM", at("2026-12-20T18:00:00"))).toEqual({
      at: new Date(at("2026-12-20T14:00:00")),
    });
    expect(spoken("2 PM today")).toEqual({ at: new Date(at("2026-12-18T14:00:00")) });
    expect(spoken("4 PM")).toEqual({ at: new Date(at("2026-12-18T16:00:00")) });
  });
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

describe("days and dates, read by code and never by the model", () => {
  // Fri 18 Dec 2026, 15:20.
  it.each([
    ["yesterday 5 pm", "2026-12-17T17:00:00"],
    ["2 units O+ by yesterday 5 pm", "2026-12-17T17:00:00"],
    ["8 am today", "2026-12-18T08:00:00"],
    ["this morning at 8 am", "2026-12-18T08:00:00"],
    ["3 hours ago", "2026-12-18T12:20:00"],
    ["last night 11 pm", "2026-12-17T23:00:00"],
    ["beeta kal shaam 5 baje", "2026-12-17T17:00:00"],
    ["2 ghante pehle", "2026-12-18T13:20:00"],
    ["Emergency: 3 units O neg needed Sunday 11am", "2026-12-20T11:00:00"],
    ["2 units by 20 Dec 9 pm", "2026-12-20T21:00:00"],
    ["2 units by 20/12 21:00", "2026-12-20T21:00:00"],
    ["by 2 Jan 9 am", "2027-01-02T09:00:00"],
    ["15 Dec 9 am", "2026-12-15T09:00:00"],
    ["in 2 hours", "2026-12-18T17:20:00"],
    ["O+ 2 units urgent, 3 hours", "2026-12-18T18:20:00"],
    ["in 2 hours 30 minutes", "2026-12-18T17:50:00"],
    ["in an hour and a half", "2026-12-18T16:50:00"],
    ["in a couple of hours", "2026-12-18T17:20:00"],
    ["in 2 days at 5 pm", "2026-12-20T17:00:00"],
    ["1730 hrs", "2026-12-18T17:30:00"],
    ["by midnight", "2026-12-19T00:00:00"],
    ["tonight 12 am", "2026-12-19T00:00:00"],
    ["aaj raat 12 baje", "2026-12-19T00:00:00"],
    ["kal subah 9 baje tak", "2026-12-19T09:00:00"],
    ["two A negative units by eleven tonight, urgent", "2026-12-18T23:00:00"],
    ["nine in the morning tomorrow", "2026-12-19T09:00:00"],
    ["by half past five pm", "2026-12-18T17:30:00"],
    ["at nine at night", "2026-12-18T21:00:00"],
    ["कल सुबह 9 बजे तक", "2026-12-19T09:00:00"],
    ["३ घंटे में", "2026-12-18T18:20:00"],
  ])("%s", (message, when) => {
    expect(resolve(readable(message))).toBe(at(when));
  });

  it("a day with no certain hour gives the day, and the hour is asked", () => {
    for (const said of ["tomorrow", "by tomorrow at 9", "midnight tomorrow"])
      expect(resolve(said), said).toEqual({ day: new Date(at("2026-12-19T12:00:00")) });
    expect(resolve("Sunday")).toEqual({ day: new Date(at("2026-12-20T12:00:00")) });
  });

  it("what is not certain is not guessed", () => {
    for (const said of ["next Friday 9 am", "31 Feb 9 am", "in 0 hours"])
      expect(resolve(said), said).toBeUndefined();
  });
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
