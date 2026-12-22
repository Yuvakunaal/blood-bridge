import { describe, expect, it } from "vitest";
import {
  ambiguousHour,
  applyChoice,
  formatFromNow,
  formatWhen,
  nextQuestion,
  timeChoices,
  type CheckInput,
  type RequestDraft,
} from "../src/index.js";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-18T12:00:00+05:30"); // Fri 18 Dec, 12:00
const at = (local: string) => new Date(`${local}+05:30`).toISOString();
const full: RequestDraft = {
  recipient: "O-",
  units: 2,
  neededBy: at("2026-12-18T16:00:00"),
  urgency: "urgent",
};
const ask = (draft: RequestDraft, extra: Partial<CheckInput> = {}) =>
  nextQuestion({ draft, now: NOW, timeZone: TZ, ...extra });

describe("time wording", () => {
  it('reads as "Sun 20 Dec, 21:04 (in 57 h 4 min)"', () => {
    expect(formatWhen(at("2026-12-20T21:04:00"), NOW, TZ)).toBe(
      "Sun 20 Dec, 21:04 (in 57 h 4 min)",
    );
  });
  it.each([
    [25, "in 25 min"],
    [239, "in 3 h 59 min"],
    [240, "in 4 h"],
    [-61, "1 h 1 min ago"],
    [60 * 47, "in 47 h"],
    [60 * 24 * 9, "in 9 days"],
    [-12, "12 min ago"],
  ])("%i minutes reads %s", (minutes, text) => {
    expect(formatFromNow(new Date(NOW.getTime() + minutes * 60_000), NOW)).toBe(text);
  });
});

describe("a complete, ordinary request", () => {
  it("is saved without a question", () => {
    expect(ask(full)).toBeNull();
  });
});

describe("missing fields: one question at a time, in order", () => {
  it.each([
    [{}, "missing_group"],
    [{ recipient: "A-" }, "missing_units"],
    [{ recipient: "A-", units: 2 }, "missing_time"],
    [{ recipient: "A-", units: 2, neededBy: at("2026-12-18T16:00:00") }, "missing_urgency"],
  ] as const)("%j asks %s", (draft, id) => {
    const q = ask(draft as RequestDraft)!;
    expect(q.id).toBe(id);
    expect(q.choices.length).toBeGreaterThanOrEqual(1);
    expect(q.choices.length).toBeLessThanOrEqual(3);
  });

  it("the time question offers within an hour, tonight 23:00 and pick a time", () => {
    const q = ask({ recipient: "A-", units: 2 })!;
    expect(q.question).toBe("By when are they needed?");
    expect(q.choices.map((c) => c.label)).toEqual([
      "Within 1 hour",
      "Tonight 23:00",
      "Pick a time",
    ]);
    expect(q.choices[1]!.patch!.neededBy).toBe(at("2026-12-18T23:00:00"));
  });

  it("late at night, the second time choice is tomorrow 08:00", () => {
    const late = new Date("2026-12-18T22:00:00+05:30");
    expect(timeChoices(late, TZ).map((c) => c.label)).toEqual([
      "Within 1 hour",
      "Tomorrow 08:00",
      "Pick a time",
    ]);
  });

  it("offers the previous group when there was one", () => {
    expect(ask({}, { previousGroup: "A-" })!.choices[0]).toMatchObject({
      label: "Same as last time (A−)",
      patch: { recipient: "A-" },
    });
  });
});

describe("urgency against time", () => {
  const far = { ...full, urgency: "emergency" as const, neededBy: at("2026-12-20T11:00:00") };

  it("Emergency needed in 47 h asks, with the three choices", () => {
    const q = ask(far)!;
    expect(q.id).toBe("urgency_time");
    expect(q.question).toBe(
      "You marked this Emergency, but it's needed in 47 h (Sun 20 Dec, 11:00). Is that right?",
    );
    expect(q.choices.map((c) => c.label)).toEqual([
      "Keep as Emergency",
      "Change to Urgent",
      "Change the time",
    ]);
  });

  it("Keep as Emergency is not asked again for the same values", () => {
    const q = ask(far)!;
    const next = applyChoice(far, [], q.choices[0]!);
    expect(ask(next.draft, { accepted: next.accepted })).toBeNull();
  });

  it("but is asked again when the time changes", () => {
    const q = ask(far)!;
    const next = applyChoice(far, [], q.choices[0]!);
    const later = { ...next.draft, neededBy: at("2026-12-21T11:00:00") };
    expect(ask(later, { accepted: next.accepted })!.id).toBe("urgency_time");
  });

  it("Change to Urgent sets urgency in code", () => {
    const q = ask(far)!;
    expect(applyChoice(far, [], q.choices[1]!).draft.urgency).toBe("urgent");
  });

  it("Change the time clears the time and asks for it", () => {
    const q = ask(far)!;
    const next = applyChoice(far, [], q.choices[2]!);
    expect(next.draft.neededBy).toBeUndefined();
    expect(ask(next.draft)!.id).toBe("missing_time");
  });

  it("Emergency within 6 h and Routine after 2 h are not asked", () => {
    expect(ask({ ...full, urgency: "emergency", neededBy: at("2026-12-18T17:30:00") })).toBeNull();
    expect(ask({ ...full, urgency: "routine", neededBy: at("2026-12-18T15:00:00") })).toBeNull();
  });

  it("Routine needed in 90 minutes asks", () => {
    const q = ask({ ...full, urgency: "routine", neededBy: at("2026-12-18T13:30:00") })!;
    expect(q.question).toBe(
      "You marked this Routine, but it's needed in 1 h 30 min (13:30). Is that right?",
    );
    expect(q.choices[0]!.label).toBe("Keep as Routine");
  });
});

describe("deadlines", () => {
  it("a time in the past asks for a new time, with no keep option", () => {
    const q = ask({ ...full, neededBy: at("2026-12-18T11:00:00") })!;
    expect(q.id).toBe("time_past");
    expect(q.question).toBe("That time has passed (Fri 18 Dec, 11:00). By when are they needed?");
    expect(q.choices.map((c) => c.label)).not.toContain("Keep this time");
  });

  it("less than 30 minutes away asks, and Keep this time accepts it", () => {
    const soon = { ...full, neededBy: at("2026-12-18T12:20:00") };
    const q = ask(soon)!;
    expect(q.id).toBe("time_soon");
    expect(q.question).toBe(
      "That's only 20 minutes away (12:20). Is there time for transport and checks?",
    );
    const next = applyChoice(soon, [], q.choices[0]!);
    expect(ask(next.draft, { accepted: next.accepted })).toBeNull();
  });

  it("more than 7 days ahead asks", () => {
    const q = ask({ ...full, neededBy: at("2026-12-26T12:00:00") })!;
    expect(q.id).toBe("date_far");
    expect(q.question).toBe("That's 8 days away (Sat 26 Dec, 12:00). Is the date right?");
  });
});

describe("ambiguous times", () => {
  it.each(["at 9", "9", "by 9:30", "needed at 11", "20 Dec at 9"])("%j has no AM or PM", (text) => {
    expect(ambiguousHour(text)).toBeDefined();
  });

  it.each([
    "at 9pm",
    "9 am",
    "21:00",
    "09:00",
    "tonight 11",
    "by 23:30",
    "tomorrow morning at 9",
    "by 3 in the afternoon",
    "2 units",
  ])("%j is clear", (text) => {
    expect(ambiguousHour(text)).toBeUndefined();
  });

  it('"at 9" at noon offers tonight 21:00 first, then tomorrow 09:00', () => {
    const q = ask({ ...full, neededBy: at("2026-12-18T21:00:00") }, { neededByText: "at 9" })!;
    expect(q.id).toBe("time_ambiguous");
    expect(q.choices.map((c) => c.label)).toEqual(["Fri 18 Dec, 21:00", "Sat 19 Dec, 09:00"]);
    const next = applyChoice(q.choices.length ? full : full, [], q.choices[1]!);
    expect(next.draft.neededBy).toBe(at("2026-12-19T09:00:00"));
    expect(ask(next.draft, { accepted: next.accepted, neededByText: "at 9" })).toBeNull();
  });

  it('"tomorrow" just before midnight asks which day', () => {
    const late = new Date("2026-12-18T23:30:00+05:30");
    const q = nextQuestion({
      draft: { ...full, neededBy: at("2026-12-19T10:00:00") },
      neededByText: "tomorrow 10:00",
      now: late,
      timeZone: TZ,
    })!;
    expect(q.id).toBe("time_ambiguous");
    expect(q.choices.map((c) => c.label)).toEqual(["Sat 19 Dec, 10:00", "Sun 20 Dec, 10:00"]);
  });

  it('"tomorrow" at noon is clear', () => {
    expect(
      ask({ ...full, neededBy: at("2026-12-19T10:00:00") }, { neededByText: "tomorrow 10:00" }),
    ).toBeNull();
  });
});

describe("units", () => {
  it("more than 4 units asks, 4 does not", () => {
    expect(ask({ ...full, units: 4 })).toBeNull();
    const q = ask({ ...full, units: 6 })!;
    expect(q.question).toBe("6 units is more than usual for one request. Is that right?");
    expect(q.choices.map((c) => c.label)).toEqual([
      "Keep 6 units",
      "Change to 4 units",
      "Type an amount",
    ]);
  });

  it("0 units asks how many", () => {
    expect(ask({ ...full, units: 0 })!.question).toBe("0 units: how many units are needed?");
  });
});

describe("a different group from the previous request", () => {
  it("asks whether it is a new patient", () => {
    const q = ask(full, { previousGroup: "A-" })!;
    expect(q.question).toBe("Last request was A−, this one is O−. New patient?");
    expect(q.choices.map((c) => c.label)).toEqual(["Yes, new patient", "Use A−"]);
  });

  it("does not ask for a correction to the same request, or for the same group", () => {
    expect(ask(full, { previousGroup: "A-", correcting: true })).toBeNull();
    expect(ask(full, { previousGroup: "O-" })).toBeNull();
  });
});

describe("exploratory test replay: Within 1 hour", () => {
  it.each([
    // Exactly one hour on the clock (10: 13:49 gave 14:45), and never more than 60 minutes.
    ["2026-12-18T15:22:00", "2026-12-18T16:22:00"], // 3.1: was 16:25, then 16:20
    ["2026-12-18T15:25:00", "2026-12-18T16:25:00"], // 3.4: was 16:30
    ["2026-12-18T16:15:30", "2026-12-18T17:15:00"], // 10.2: was 17:20
    ["2026-12-18T13:49:00", "2026-12-18T14:49:00"], // 10: was 14:45
  ])("at %s it is %s, exactly an hour on the clock", (from, to) => {
    const now = new Date(`${from}+05:30`);
    const choice = timeChoices(now, TZ).find((c) => c.id === "within_hour")!;
    expect(choice.patch!.neededBy).toBe(at(to));
    expect(Date.parse(choice.patch!.neededBy!) - now.getTime()).toBeLessThanOrEqual(3_600_000);
  });
});

it("a passed time with no day asks about tomorrow before anything missing", () => {
  const q = ask({ recipient: "O-" }, { tomorrow: at("2026-12-19T09:30:00") })!;
  expect(q).toMatchObject({
    id: "time_tomorrow",
    question: "9:30 AM today has passed. Do you mean tomorrow at 9:30 AM?",
    choices: [
      { label: "Yes, tomorrow at 9:30 AM", patch: { neededBy: at("2026-12-19T09:30:00") } },
      { id: "pick_time", label: "Pick another time" },
    ],
  });
});
