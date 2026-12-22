import { describe, expect, it } from "vitest";
import { createConversation } from "../src/desk/conversation.js";
import { createDeskStore } from "../src/desk/store.js";

const TZ = "Asia/Kolkata";
const NOW = new Date("2026-12-18T12:00:00+05:30"); // Fri 18 Dec, 12:00
const at = (local: string) => new Date(`${local}+05:30`).toISOString();

function setup() {
  const desk = createDeskStore({ now: () => NOW });
  const chat = createConversation({ desk, now: () => NOW, timeZone: TZ });
  return { desk, chat };
}

const EMERGENCY_47H = {
  group: "O neg",
  units: 3,
  urgency: "emergency",
  neededBy: at("2026-12-20T11:00:00"),
};

describe("sanity checks before saving", () => {
  it("Emergency needed in 47 h asks instead of saving", () => {
    const { desk, chat } = setup();
    const out = chat.draft(EMERGENCY_47H);
    expect(out).toMatchObject({
      ok: false,
      saved: false,
      message:
        "You marked this Emergency, but it's needed in 47 h (Sun 20 Dec, 11:00). Is that right?",
      ask: {
        id: "urgency_time",
        choices: [
          { label: "Keep as Emergency" },
          { label: "Change to Urgent" },
          { label: "Change the time" },
        ],
      },
    });
    expect(desk.getSnapshot().status).toBe("empty");
  });

  it("choosing Keep as Emergency saves in code", () => {
    const { desk, chat } = setup();
    chat.draft(EMERGENCY_47H);
    const out = chat.choose("keep_emergency");
    expect(out).toMatchObject({
      ok: true,
      saved: true,
      message:
        "Draft saved (version 1): O−, 3 units red cells, Emergency, needed by Sun 20 Dec, 11:00 (in 47 h). Review it before sign-off.",
    });
    expect(desk.getSnapshot().request).toMatchObject({ recipient: "O-", urgency: "emergency" });
  });

  it("choosing Change to Urgent changes the value in code and saves", () => {
    const { desk, chat } = setup();
    chat.draft(EMERGENCY_47H);
    expect(chat.choose("to_urgent")).toMatchObject({ ok: true, saved: true });
    expect(desk.getSnapshot().request!.urgency).toBe("urgent");
  });

  it("choosing Change the time asks for a time, keeping the rest", () => {
    const { chat } = setup();
    chat.draft(EMERGENCY_47H);
    const out = chat.choose("change_time");
    expect(out).toMatchObject({
      ask: { id: "missing_time" },
      sofar: "So far: O−, 3 units, needed by ?, Emergency",
    });
  });

  it("a typed yes comes back from the assistant as confirm, and saves", () => {
    const { chat } = setup();
    chat.draft(EMERGENCY_47H);
    expect(chat.draft({ confirm: ["urgency_time"] })).toMatchObject({ ok: true, saved: true });
  });

  it("a typed new time replaces the old one and is checked again", () => {
    const { desk, chat } = setup();
    chat.draft(EMERGENCY_47H);
    expect(chat.draft({ neededBy: at("2026-12-18T15:00:00"), neededByText: "3pm" })).toMatchObject({
      ok: true,
    });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-18T15:00:00"));
  });

  it("a choice that asks the coordinator to type changes nothing", () => {
    const { desk, chat } = setup();
    chat.draft({ group: "A-", units: 2 });
    expect(chat.choose("pick_time")).toMatchObject({
      typed: true,
      message: "By when are the units needed? For example: today 22:30.",
    });
    expect(desk.getSnapshot().status).toBe("empty");
  });
});

describe("only what is missing", () => {
  it('"2 units A neg" asks only for the time, and shows what is understood', () => {
    const { chat } = setup();
    const out = chat.draft({ group: "A neg", units: 2 });
    expect(out).toMatchObject({
      message: "By when are they needed?",
      sofar: "So far: A−, 2 units, needed by ?",
      ask: {
        choices: [{ label: "Within 1 hour" }, { label: "Tonight 23:00" }, { label: "Pick a time" }],
      },
    });
    expect(chat.view()).toMatchObject({
      sofar: "So far: A−, 2 units, needed by ?",
      question: { id: "missing_time" },
    });
  });

  it("keeps the pending draft across turns and never asks again what was given", () => {
    const { desk, chat } = setup();
    chat.draft({ group: "A neg", units: 2 });
    expect(chat.choose("tonight_2300")).toMatchObject({ ask: { id: "missing_urgency" } });
    expect(chat.draft({ urgency: "urgent" })).toMatchObject({ ok: true, saved: true });
    expect(desk.getSnapshot().request).toMatchObject({
      recipient: "A-",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-18T23:00:00"),
    });
  });

  it("asks one field at a time, in order: group, units, time, urgency", () => {
    const { chat } = setup();
    const asked: string[] = [];
    const steps = [{}, { group: "B pos" }, { units: 1 }, { neededBy: at("2026-12-18T20:00:00") }];
    for (const step of steps) {
      const out = chat.draft(step);
      if ("ask" in out && out.ask) asked.push(out.ask.id);
    }
    expect(asked).toEqual(["missing_group", "missing_units", "missing_time", "missing_urgency"]);
    expect(new Set(asked).size).toBe(asked.length);
    expect(chat.view().sofar).toBe("So far: B+, 1 unit, needed by Fri 18 Dec, 20:00 (in 8 h)");
  });

  it("Within 1 hour is a time choice applied in code", () => {
    const { chat } = setup();
    chat.draft({ group: "A neg", units: 2, urgency: "urgent" });
    expect(chat.choose("within_hour")).toMatchObject({
      ok: true,
      saved: true,
      request: { neededBy: at("2026-12-18T13:00:00") },
    });
    expect(chat.view()).toEqual({});
  });

  it('"at 9" asks morning or evening, and the choice saves', () => {
    const { desk, chat } = setup();
    const out = chat.draft({
      group: "B+",
      units: 1,
      urgency: "urgent",
      neededBy: at("2026-12-18T21:00:00"),
      neededByText: "at 9",
    });
    expect(out).toMatchObject({
      ask: {
        id: "time_ambiguous",
        choices: [{ label: "Fri 18 Dec, 21:00" }, { label: "Sat 19 Dec, 09:00" }],
      },
    });
    expect(chat.choose("earlier_time")).toMatchObject({ ok: true, saved: true });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-18T21:00:00"));
  });

  it("an unreadable group is asked about, keeping the rest", () => {
    const { chat } = setup();
    expect(chat.draft({ group: "C+", units: 2 })).toMatchObject({
      ask: { id: "missing_group" },
      sofar: "So far: group ?, 2 units, needed by ?",
    });
  });

  it("3.10: more than 10 units is refused at once, with no choice above 10", () => {
    const { desk, chat } = setup();
    chat.heard("15 units O+ by tomorrow noon, routine");
    const out = chat.draft({ group: "O+", units: 15, urgency: "routine" });
    expect(out).toMatchObject({
      saved: false,
      message:
        "15 units is more than Blood Bridge handles in one request (at most 10). For more, call the blood banks directly. How many units for this request?",
      ask: { choices: [{ label: "10 units" }, { label: "Type an amount" }] },
    });
    expect(out.message).not.toMatch(/Keep 15/);
    expect(desk.getSnapshot().status).toBe("empty");
    expect(chat.choose("max_units")).toMatchObject({
      saved: true,
      message: expect.stringContaining("O+, 10 units red cells, Routine"),
    });
  });

  it("8.7: a signed-off request offers no new request above 10 units", () => {
    const { desk, chat } = setup();
    chat.draft({ group: "O-", units: 1, urgency: "urgent", neededBy: at("2026-12-19T09:00:00") });
    desk.signOff(desk.getSnapshot().version);
    const out = chat.draft({ units: 50 });
    expect(out).toMatchObject({ saved: false });
    expect(out).not.toHaveProperty("ask");
    expect(out.message).toContain("1 to 10");
  });
});

describe("previous request and sign-off", () => {
  it.each([
    [
      "New request",
      (desk: ReturnType<typeof setup>["desk"], chat: ReturnType<typeof setup>["chat"]) => {
        desk.newRequest();
        chat.clear();
      },
    ],
    [
      "New chat",
      (desk: ReturnType<typeof setup>["desk"], chat: ReturnType<typeof setup>["chat"]) => {
        desk.newRequest();
        chat.clear({ chat: true });
      },
    ],
    [
      "cancel",
      (_desk: ReturnType<typeof setup>["desk"], chat: ReturnType<typeof setup>["chat"]) => {
        chat.stop("cancel");
      },
    ],
  ])('3.2: after %s, a request for another group saves with no "New patient?"', (_, end) => {
    const { desk, chat } = setup();
    chat.draft({ group: "O-", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
    end(desk, chat);
    chat.heard("pls arrange 3 bags B positive by 6pm today, urgent");
    const out = chat.draft({ group: "B positive", units: 3, urgency: "urgent" });
    expect(out).toMatchObject({
      saved: true,
      message:
        "Draft saved (version 1): B+, 3 units red cells, Urgent, needed by Fri 18 Dec, 18:00 (in 6 h). Review it before sign-off.",
    });
    expect(out.message).not.toMatch(/New patient/);
  });

  it("another group on a saved draft is a correction, said plainly", () => {
    const { chat } = setup();
    chat.draft({ group: "O-", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
    chat.heard("actually B+");
    expect(chat.draft({ group: "B+" }).message).toMatch(
      /^Changed: Group O− → B\+\. Draft saved \(version 2\)/,
    );
  });

  it("refuses changes after sign-off", () => {
    const { desk, chat } = setup();
    const saved = chat.draft({
      group: "A-",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-18T18:00:00"),
    });
    desk.signOff(saved.ok ? saved.version : -1);
    expect(chat.draft({ units: 3 })).toMatchObject({
      ok: false,
      message: expect.stringContaining("signed off and locked"),
    });
  });
});

describe("read-back before sign-off", () => {
  it("one line from the saved request, in the chat's time format", () => {
    const { chat } = setup();
    chat.draft(EMERGENCY_47H);
    const saved = chat.choose("keep_emergency");
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(chat.readBack(saved.request)).toBe(
      "Signing off: O−, 3 units red cells, Emergency, needed by Sun 20 Dec, 11:00 (in 47 h). Patient details stay on this page.",
    );
  });
});

const SAVED = {
  group: "A neg",
  units: 2,
  urgency: "urgent",
  neededBy: at("2026-12-18T15:00:00"),
};

describe("corrections, cancel and changes after sign-off", () => {
  it('"make it 3 units" changes the saved draft, shows the change and bumps the version', () => {
    const { desk, chat } = setup();
    expect(chat.draft(SAVED)).toMatchObject({ saved: true, version: 1 });
    const out = chat.draft({ units: 3 });
    expect(out).toMatchObject({ saved: true, version: 2 });
    expect(out.message).toMatch(/^Changed: Units 2 → 3\. Draft saved \(version 2\): A−, 3 units/);
    expect(desk.getSnapshot().request).toMatchObject({ units: 3, recipient: "A-" });
  });

  it('"actually B+" and "no, tonight" before saving: shown as changes, the rest kept', () => {
    const { chat } = setup();
    chat.draft({ group: "A neg", units: 2 }); // asks for the time
    const out = chat.draft({ group: "B+" });
    expect(out.message).toBe("Not saved yet: Group A− → B+. By when are they needed?");
    expect(chat.view().sofar).toBe("So far: B+, 2 units, needed by ?");
    const later = chat.draft({ neededBy: at("2026-12-18T23:00:00"), urgency: "urgent" });
    expect(later).toMatchObject({ saved: true, request: { recipient: "B+", units: 2 } });
  });

  it("after sign-off, a change is refused with the reason and offered as a new request", () => {
    const { desk, chat } = setup();
    const saved = chat.draft(SAVED);
    desk.signOff(saved.ok ? saved.version : -1);
    expect(desk.getSnapshot().status).toBe("signed_off");
    const out = chat.draft({ units: 3 });
    expect(out).toMatchObject({
      ok: false,
      saved: false,
      message:
        "The request is signed off and locked, so it can't be changed (asked: Units 2 → 3). Start a new request with these changes?",
      ask: {
        id: "locked",
        choices: [
          { id: "new_with_changes", label: "Start a new request with these changes" },
          { id: "keep_signed", label: "Keep the signed-off request" },
        ],
      },
    });
    expect(desk.getSnapshot()).toMatchObject({ status: "signed_off", request: { units: 2 } });
    const fresh = chat.choose("new_with_changes");
    expect(fresh).toMatchObject({ ok: true, saved: true, request: { units: 3, recipient: "A-" } });
    expect(desk.getSnapshot().status).toBe("draft");
  });

  it("after sign-off, keeping the request changes nothing; a typed yes starts the new one", () => {
    const { desk, chat } = setup();
    const saved = chat.draft(SAVED);
    desk.signOff(saved.ok ? saved.version : -1);
    chat.draft({ group: "O+" });
    expect(chat.choose("keep_signed").message).toBe(
      "Kept the signed-off request as it is. Nothing changed.",
    );
    expect(desk.getSnapshot()).toMatchObject({
      status: "signed_off",
      request: { recipient: "A-" },
    });
    chat.draft({ group: "O+" });
    expect(chat.draft({ confirm: ["locked"] })).toMatchObject({
      saved: true,
      request: { recipient: "O+", units: 2 },
    });
  });

  it("wait keeps everything and says so", () => {
    const { desk, chat } = setup();
    chat.draft(SAVED);
    expect(chat.stop("wait").message).toBe(
      "Paused. Draft version 1 (A−, 2 units) stays saved, not signed off. Nothing was sent to Northgate. Say when to go on.",
    );
    expect(desk.getSnapshot().status).toBe("draft");
  });

  it("cancel mid-question drops the open question and what wasn't saved", () => {
    const { desk, chat } = setup();
    chat.draft({ group: "A neg", units: 2 });
    expect(chat.stop("cancel").message).toBe(
      "Stopped. Nothing was saved. Nothing was sent to Northgate.",
    );
    expect(chat.view()).toEqual({});
    expect(desk.getSnapshot().status).toBe("empty");
  });

  it("start over clears the draft and says it was not signed off", () => {
    const { desk, chat } = setup();
    chat.draft(SAVED);
    expect(chat.stop("start_over").message).toBe(
      "Started over. Cleared draft version 1 (A−, 2 units); it was not signed off. Nothing was sent to Northgate. Tell me the new request.",
    );
    expect(desk.getSnapshot().status).toBe("empty");
  });
});

describe("follow-up questions read the desk, written by code", () => {
  const OFFER = {
    bankId: "northgate",
    bankName: "Northgate Blood Centre",
    group: "O-",
    unitsAvailable: 6,
    earliestExpiry: "2026-12-27",
    travelMinutes: 35,
    updatedAt: "2026-12-18T06:20:00Z",
  };

  it("status and time until needed, at each stage", () => {
    const { desk, chat } = setup();
    expect(chat.brief()).toEqual({ summary: "No request yet.", answers: expect.any(Object) });
    chat.draft({ group: "O neg", units: 2 });
    expect(chat.brief().summary).toBe("No request yet. So far: O−, 2 units, needed by ?.");
    const saved = chat.draft({ neededBy: at("2026-12-18T15:00:00"), urgency: "urgent" });
    expect(chat.brief()).toEqual({
      summary:
        "Draft version 1: O−, 2 units red cells, Urgent, needed by Fri 18 Dec, 15:00 (in 3 h). Not signed off yet.",
      neededIn: "in 3 h",
      answers: expect.any(Object),
    });
    desk.signOff(saved.ok ? saved.version : -1);
    expect(chat.brief().summary).toBe(
      "Signed off: O−, 2 units red cells, Urgent, needed by Fri 18 Dec, 15:00 (in 3 h). Northgate has not been asked yet.",
    );
  });

  it("why this bank: the ranking's own reasons", () => {
    const { desk, chat } = setup();
    const saved = chat.draft({ ...SAVED, group: "O neg" });
    desk.signOff(saved.ok ? saved.version : -1);
    desk.recordOffer(OFFER);
    const brief = chat.brief();
    expect(brief.summary).toMatch(
      /1 offer recorded; ranked first: Northgate Blood Centre \(O−, 6 units\)\.$/,
    );
    expect(brief.ranking).toMatchObject({
      ranked: [
        {
          place: 1,
          bank: "Northgate Blood Centre",
          group: "O−",
          reasons: expect.arrayContaining([
            "Exact group match (O−).",
            "Can supply all 2 units (6 available).",
            "35 min away.",
          ]),
        },
      ],
      excluded: [],
    });
  });

  it('keeps the previous request for "same as before but O+"', () => {
    const { desk, chat } = setup();
    chat.draft(SAVED);
    desk.newRequest();
    expect(chat.brief().previous).toBeUndefined();
    chat.heard("same as before but O+");
    expect(chat.brief().previous).toEqual({
      group: "A-",
      units: 2,
      urgency: "urgent",
    });
  });
});

describe("next-step chips fit the desk's state", () => {
  it("never offer a step the desk would refuse now", () => {
    const { desk, chat } = setup();
    expect(chat.nextSteps()).toEqual(["Who can donate to O−?", "What can you help with?"]);
    chat.draft({ group: "O neg", units: 2 });
    expect(chat.nextSteps()).toEqual([]); // the open question's answers show instead
    const saved = chat.draft({ neededBy: at("2026-12-18T15:00:00"), urgency: "urgent" });
    expect(chat.nextSteps()).toEqual(["Sign off", "Change something"]);
    desk.signOff(saved.ok ? saved.version : -1);
    expect(chat.nextSteps()).toEqual([
      "Ask banks",
      "What does Northgate have?",
      "What's the status?",
    ]);
    desk.recordOffer({
      bankId: "northgate",
      bankName: "Northgate Blood Centre",
      group: "O-",
      unitsAvailable: 6,
      earliestExpiry: "2026-12-27",
      travelMinutes: 35,
      updatedAt: "2026-12-18T06:20:00Z",
    });
    // Northgate ranks first and takes holds: reserving is the next step.
    const units = desk.getSnapshot().request!.units;
    expect(chat.nextSteps()).toEqual([
      `Reserve ${units} ${units === 1 ? "unit" : "units"} at Northgate`,
      "Why this bank?",
      "Start a new request",
    ]);
    desk.newRequest();
    expect(chat.nextSteps()).toEqual(["Same as before", "Who can donate to O−?"]);
    for (const steps of [chat.nextSteps()]) expect(steps.length).toBeLessThanOrEqual(3);
  });
});

describe("report fixes: version, time, cancel and written answers", () => {
  const NG = {
    bankId: "northgate",
    bankName: "Northgate Blood Centre",
    group: "O-",
    unitsAvailable: 6,
    earliestExpiry: "2026-12-27",
    travelMinutes: 35,
    updatedAt: "2026-12-18T06:20:00Z",
  };
  const O_NEG = {
    group: "O neg",
    units: 3,
    urgency: "urgent",
    neededBy: at("2026-12-19T14:30:00"),
  };

  it("the version people see starts at 1 for each request and only counts saved drafts", () => {
    const { desk, chat } = setup();
    expect(chat.draft(O_NEG).message).toMatch(/^Draft saved \(version 1\)/);
    expect(chat.draft({ units: 2 }).message).toMatch(/Draft saved \(version 2\)/);
    desk.signOff(desk.getSnapshot().version);
    desk.recordOffer(NG);
    expect(desk.getSnapshot().revision).toBe(2);
    desk.newRequest();
    expect(chat.draft(O_NEG).message).toMatch(/version 1\)/);
  });

  it("changing only the time keeps the draft's day", () => {
    const { desk, chat } = setup();
    chat.draft(O_NEG); // Sat 19 Dec, 14:30
    // The model put 21:00 on today; a time alone keeps the request's day.
    const out = chat.draft({ neededBy: at("2026-12-18T21:00:00"), neededByText: "21:00" });
    expect(out.message).toContain("Changed: Needed by Sat 19 Dec, 14:30 → Sat 19 Dec, 21:00.");
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-19T21:00:00"));
  });

  it('"change the time to 9" offers morning and evening on the draft\'s own day', () => {
    const { chat } = setup();
    chat.draft(O_NEG);
    const out = chat.draft({ neededBy: at("2026-12-18T21:00:00"), neededByText: "9" });
    expect(out.ok).toBe(false);
    if (!out.ok)
      expect(out.ask?.choices.map((c) => c.label)).toEqual([
        "Sat 19 Dec, 09:00",
        "Sat 19 Dec, 21:00",
      ]);
  });

  it("a day named with the time is kept as given", () => {
    const { desk, chat } = setup();
    chat.draft(O_NEG);
    chat.draft({ neededBy: at("2026-12-18T21:00:00"), neededByText: "tonight 9 PM" });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-18T21:00:00"));
  });

  it("cancel: a draft is cancelled at once and logged", () => {
    const { desk, chat } = setup();
    chat.draft(O_NEG);
    expect(chat.stop("cancel").message).toBe(
      "Cancelled draft version 1 (O−, 3 units). It was never signed off, and nothing was sent to Northgate.",
    );
    expect(desk.getSnapshot().status).toBe("empty");
    expect(desk.getSnapshot().timeline.at(-1)!.kind).toBe("request_cancelled");
  });

  it("cancel: a signed-off request is confirmed first, then cancelled or kept", () => {
    const { desk, chat } = setup();
    chat.draft(O_NEG);
    desk.signOff(desk.getSnapshot().version);
    const asked = chat.stop("cancel");
    expect(asked.message).toMatch(
      /^Cancel the signed-off request \(O−, 3 units, needed by Sat 19 Dec, 14:30/,
    );
    expect(chat.store.getState().question?.choices.map((c) => c.label)).toEqual([
      "Cancel the request",
      "Keep it",
    ]);
    expect(chat.choose("keep_request").message).toBe(
      "Kept the signed-off request. Nothing changed.",
    );
    expect(desk.getSnapshot().status).toBe("signed_off");
    chat.stop("cancel");
    expect(chat.choose("confirm_cancel").message).toMatch(
      /^Cancelled the signed-off request \(O−, 3 units\)\. Nothing more will be sent to Northgate\./,
    );
    expect(desk.getSnapshot().status).toBe("empty");
    expect(desk.getSnapshot().timeline.at(-1)!.text).toContain("Request cancelled");
  });

  it("status, next step, help and why are written by code from the desk", () => {
    const { desk, chat } = setup();
    expect(chat.brief().answers.next).toMatch(/^\*\*Next:\*\* Tell me the request/);
    chat.draft(O_NEG);
    expect(chat.brief().answers.status).toMatch(/^\*\*Draft version 1\*\*, not signed off yet/);
    expect(chat.brief().answers.next).toContain("Get draft version 1 signed off");
    desk.signOff(desk.getSnapshot().version);
    expect(chat.brief().answers.next).toContain("Ask banks");
    desk.recordOffer(NG);
    const { status, next, help, why } = chat.brief().answers;
    expect(status).toContain("**Offers:** 1 group offered by Northgate Blood Centre.");
    expect(status).toContain(
      "**Ranked first:** Northgate Blood Centre, 6 units of O− available at the time of the offer (exact match, full supply",
    );
    // Northgate ranks first and takes holds: the next step is to reserve there.
    expect(next).toContain(
      'Reserve 3 units of O− at Northgate (ranked first, 35 min away): say "reserve 3 units at Northgate". You confirm in Northgate\'s window, then Northgate staff approve.',
    );
    expect(next).not.toMatch(/\bArrange\b|aren't available/);
    expect(help).toContain("**Sign-off.**");
    expect(help).toContain("**Reserve.**");
    expect(help).toContain("**Now:** Reserve 3 units");
    expect(why).toMatch(/^\*\*Northgate Blood Centre ranks first\*\* with 6 units of O−/);
    expect(why).toContain("- Earliest expiry 27 Dec.");
  });

  it("7.7: “is the patient going to get blood in time?” says what the stock covers, not a promise", () => {
    const { desk, chat } = setup();
    expect(chat.brief().answers.time).toBe("There's no request yet, so there's nothing to time.");
    chat.draft(O_NEG);
    desk.signOff(desk.getSnapshot().version);
    expect(chat.brief().answers.time).toMatch(/^I can't tell yet: Northgate hasn't been asked/);
    desk.recordOffer(NG);
    expect(chat.brief().answers.time).toBe(
      "**Northgate Blood Centre's stock covers it:** 6 units of O− for the 3 units needed, 35 min away, and it's needed in 26 h 30 min (Sat 19 Dec, 14:30). **Nothing is reserved yet:** say \"reserve 3 units at Northgate\".",
    );
    expect(chat.brief().answers.time).not.toMatch(/^Yes/);
  });
});

describe("exploratory test replays: stale state", () => {
  it('3.12: an abandoned "15 units O+ … routine" leaves nothing behind after New request and New chat', () => {
    const { desk, chat } = setup();
    chat.heard("15 units O+ by tomorrow noon, routine");
    const abandoned = chat.draft({
      group: "O+",
      units: 15,
      urgency: "routine",
      neededBy: at("2026-12-19T12:00:00"),
      neededByText: "tomorrow noon",
    });
    expect(abandoned.saved).toBe(false);
    expect(chat.store.getState().pending).not.toBeNull();
    // New request, then New chat.
    desk.newRequest();
    chat.clear();
    chat.clear({ chat: true });
    expect(chat.store.getState()).toMatchObject({ pending: null, question: null, accepted: [] });
    // The model carries Routine over from the chat and moves the passed 6 AM to tomorrow.
    chat.heard("1 unit O- by 6 AM today");
    const out = chat.draft({
      group: "O-",
      units: 1,
      urgency: "routine",
      neededBy: at("2026-12-19T06:00:00"),
    });
    expect(out).toMatchObject({
      saved: false,
      message:
        "That time has passed (Fri 18 Dec, 06:00). By when are they needed? Urgency comes next.",
      sofar: "So far: O−, 1 unit, needed by ?",
    });
    expect(out.message).not.toMatch(/Changed|New patient/);
    expect(desk.getSnapshot().status).toBe("empty");
    // A new time, and then urgency is asked: it was never given.
    expect(chat.choose("within_hour")).toMatchObject({
      saved: false,
      message: "How urgent is it?",
      ask: { id: "missing_urgency" },
    });
  });

  it("New request clears unsaved values even when the desk is already empty", () => {
    const { chat } = setup();
    chat.heard("2 units O neg");
    chat.draft({ group: "O neg", units: 2 });
    expect(chat.store.getState().pending).not.toBeNull();
    chat.clear();
    expect(chat.store.getState().pending).toBeNull();
  });

  it("an urgency the message doesn't name is not taken from the model", () => {
    const { chat } = setup();
    chat.heard("2 units O neg by 6 PM today");
    expect(
      chat.draft({
        group: "O neg",
        units: 2,
        urgency: "urgent",
        neededBy: at("2026-12-18T18:00:00"),
      }),
    ).toMatchObject({ ask: { id: "missing_urgency" } });
  });

  it.each(["O+ wala blood chahiye, 2 unit, jaldi", "2 units O+ fast", "2 units O+ quickly please"])(
    "%s: a speed word alone keeps the urgency as it was",
    (message) => {
      const { desk, chat } = setup();
      chat.heard("2 units O+ by 6 PM today, urgent");
      chat.draft({ group: "O+", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
      expect(desk.getSnapshot().request!.urgency).toBe("urgent");
      chat.heard(message);
      chat.draft({ group: "O+", units: 2, urgency: "emergency" });
      expect(desk.getSnapshot().request!.urgency).toBe("urgent");
    },
  );

  it("a speed word alone sets no urgency on a new draft", () => {
    const { chat } = setup();
    chat.heard("O+ wala blood chahiye, 2 unit, jaldi, aaj shaam 6 baje tak");
    expect(
      chat.draft({ group: "O+", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") }),
    ).toMatchObject({ ask: { id: "missing_urgency" } });
  });

  it.each(["make it emergency", "emergency hai, jaldi"])(
    "%s: Emergency when the message says so",
    (message) => {
      const { desk, chat } = setup();
      chat.heard("2 units O+ by 6 PM today, urgent");
      chat.draft({ group: "O+", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
      chat.heard(message);
      chat.draft({ urgency: "emergency" });
      expect(desk.getSnapshot().request!.urgency).toBe("emergency");
    },
  );
});

describe("exploratory test replays: stat, ASAP and now", () => {
  it.each([
    ["Need 2 units PRBC O-ve for pt in ER, stat", { group: "O-ve", units: 2 }],
    ["GI bleed in casualty, 4u O neg ASAP", { group: "O neg", units: 4, urgency: "urgent" }],
    ["NEED 2 UNITS O NEG NOW EMERGENCY", { group: "O neg", units: 2, urgency: "emergency" }],
    ["2 units O- immediately", { group: "O-", units: 2 }],
    ["2 units O- right away", { group: "O-", units: 2 }],
  ])('%s: Emergency, with a short window, never "already passed"', (message, fields) => {
    const { desk, chat } = setup();
    chat.heard(message);
    // The model takes "now" as the needed-by time.
    const out = chat.draft({ ...fields, neededBy: NOW.toISOString() });
    expect(out).toMatchObject({
      saved: false,
      message: "Needed now, so I've marked it Emergency. How soon exactly?",
      ask: {
        choices: [{ label: "Within 30 min" }, { label: "Within 1 hour" }, { label: "Pick a time" }],
      },
    });
    expect(out.message).not.toMatch(/passed/);
    expect(chat.choose("within_30")).toMatchObject({
      saved: true,
      message: expect.stringContaining("Emergency, needed by Fri 18 Dec, 12:30 (in 30 min)"),
    });
    expect(desk.getSnapshot().request!.urgency).toBe("emergency");
  });
});

describe("exploratory test replays: changing the time", () => {
  const saved = () => {
    const { desk, chat } = setup();
    chat.heard("2 units O neg tomorrow at 2:30 PM, urgent");
    chat.draft({
      group: "O neg",
      units: 2,
      urgency: "urgent",
      neededByText: "tomorrow at 2:30 PM",
    });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-19T14:30:00"));
    return { desk, chat };
  };

  it('4.4: "make it tonight 10 pm" moves the time to tonight', () => {
    const { desk, chat } = saved();
    chat.heard("make it tonight 10 pm");
    // The model sent the old time back unchanged.
    const out = chat.draft({ neededBy: at("2026-12-19T14:30:00"), neededByText: "10 pm" });
    expect(out.message).toBe(
      "Changed: Needed by Sat 19 Dec, 14:30 → Fri 18 Dec, 22:00. Draft saved (version 2): O−, 2 units red cells, Urgent, needed by Fri 18 Dec, 22:00 (in 10 h). Review it before sign-off.",
    );
    expect(desk.getSnapshot().revision).toBe(2);
  });

  it('"today 6pm" on a draft for tomorrow moves it to today', () => {
    const { desk, chat } = saved();
    chat.heard("needed today 6pm instead");
    chat.draft({ neededByText: "today 6pm" });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-18T18:00:00"));
  });

  it("a message that changes nothing writes no new version", () => {
    const { desk, chat } = saved();
    chat.heard("2 units O neg tomorrow at 2:30 PM, urgent");
    const out = chat.draft({ group: "O neg", units: 2, urgency: "urgent" });
    expect(out).toMatchObject({
      saved: false,
      message:
        "Nothing changed: draft version 1 stays as it is (O−, 2 units red cells, Urgent, needed by Sat 19 Dec, 14:30 (in 26 h 30 min)).",
    });
    expect(desk.getSnapshot().revision).toBe(1);
  });
});

describe("exploratory test replays: Emergency confirmed once", () => {
  const confirmed = () => {
    const { desk, chat } = setup();
    chat.heard("2 units B+ tomorrow at 2:30 PM, urgent");
    chat.draft({ group: "B+", units: 2, urgency: "urgent" });
    chat.heard("change urgency to emergency");
    expect(chat.draft({ urgency: "emergency" })).toMatchObject({ ask: { id: "urgency_time" } });
    expect(chat.choose("keep_emergency")).toMatchObject({ saved: true });
    return { desk, chat };
  };

  it('4.9: "change the time to 9", then 09:00: sooner, so Emergency is not asked again', () => {
    const { desk, chat } = confirmed();
    chat.heard("change the time to 9");
    expect(chat.draft({ neededByText: "9", neededBy: at("2026-12-19T09:00:00") })).toMatchObject({
      ask: { id: "time_ambiguous" },
    });
    const out = chat.choose("earlier_time");
    expect(out).toMatchObject({ saved: true });
    expect(out.message).not.toMatch(/You marked this Emergency/);
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-19T09:00:00"));
  });

  it("a later time makes the gap larger, so it is asked again", () => {
    const { chat } = confirmed();
    chat.heard("make it tomorrow 9 pm");
    expect(chat.draft({})).toMatchObject({ ask: { id: "urgency_time" } });
  });
});

describe("exploratory test replay: short time and Routine in one question", () => {
  it('3.14: "2 units A+ in 29 minutes, routine" asks once, then saves', () => {
    const { desk, chat } = setup();
    // 29 minutes left by the time the model's call lands.
    chat.heard("2 units A+ in 29 minutes, routine");
    const out = chat.draft({ group: "A+", units: 2, urgency: "routine" });
    expect(out).toMatchObject({
      saved: false,
      message:
        "That's only 29 minutes away (12:29), and it's marked Routine. Is there time for transport and checks, and is Routine right?",
      ask: {
        choices: [
          { label: "Make it Urgent" },
          { label: "Make it Emergency" },
          { label: "Keep Routine" },
          { label: "Change the time" },
        ],
      },
    });
    expect(chat.choose("to_urgent")).toMatchObject({ saved: true });
    expect(desk.getSnapshot().request).toMatchObject({ recipient: "A+", urgency: "urgent" });
  });

  it("2 units A+ in 30 minutes, routine", () => {
    const { chat } = setup();
    chat.heard("2 units A+ in 30 minutes, routine");
    const out = chat.draft({ group: "A+", units: 2, urgency: "routine" });
    expect(out.message).toContain("only 30 minutes away");
    expect(out.message).toContain("is Routine right?");
    expect(chat.choose("keep_routine")).toMatchObject({ saved: true });
  });
  it("Keep Routine answers both questions", () => {
    const { chat } = setup();
    chat.heard("2 units A+ in 20 minutes, routine");
    chat.draft({ group: "A+", units: 2, urgency: "routine" });
    expect(chat.choose("keep_routine")).toMatchObject({ saved: true });
  });

  it("with no urgency yet, the short time and the urgency are one question", () => {
    const { chat } = setup();
    chat.heard("2 units A+ in 20 minutes");
    expect(chat.draft({ group: "A+", units: 2 })).toMatchObject({
      message: "That's only 20 minutes away (12:20). How urgent is it?",
    });
    expect(chat.choose("emergency")).toMatchObject({ saved: true });
  });
});

describe("exploratory test replay: two requests in one message", () => {
  it("10.3: drafts bed 4's request and keeps bed 7's waiting", () => {
    const { desk, chat } = setup();
    chat.heard("2 units O- for bed 4 and 1 unit A+ for bed 7, both urgent by 10 pm");
    // The model could not pick one group, so it sent none.
    const out = chat.draft({ units: 2, urgency: "urgent", neededByText: "by 10 pm" });
    expect(out.message).toBe(
      "There are two requests in that message. Drafting the first now (O−, 2 units). The second (1 unit A+, urgent, by 10 pm) waits: start it with the button once this one is signed off.\n\nDraft saved (version 1): O−, 2 units red cells, Urgent, needed by Fri 18 Dec, 22:00 (in 10 h). Review it before sign-off.",
    );
    expect(chat.store.getState().queued).toBe("1 unit A+, urgent, by 10 pm");
    // Starting the queued request explicitly closes the first.
    desk.signOff(desk.getSnapshot().version);
    expect(chat.startQueued()).toBe("1 unit A+, urgent, by 10 pm");
    expect(desk.getSnapshot().status).toBe("empty");
    expect(chat.store.getState().queued).toBeUndefined();
    chat.heard("1 unit A+, urgent, by 10 pm");
    expect(chat.draft({ group: "A+", units: 1, urgency: "urgent" })).toMatchObject({
      saved: true,
      message: expect.stringContaining("A+, 1 unit red cells, Urgent, needed by Fri 18 Dec, 22:00"),
    });
  });

  it("New chat forgets a waiting request", () => {
    const { chat } = setup();
    chat.heard("2 units O- for bed 4 and 1 unit A+ for bed 7, both urgent by 10 pm");
    chat.draft({ units: 2 });
    chat.clear({ chat: true });
    expect(chat.store.getState().queued).toBeUndefined();
  });
});

describe("exploratory test replay: AB with no Rh sign", () => {
  it('3.8: "AB 2 units by 5 PM urgent" offers AB+ and AB− as answers', () => {
    const { desk, chat } = setup();
    chat.heard("AB 2 units by 5 PM urgent");
    const out = chat.draft({ group: "AB", units: 2, urgency: "urgent" });
    expect(out).toMatchObject({
      message: '"AB" has no Rh sign. Is it AB positive (AB+) or AB negative (AB−)?',
      ask: { choices: [{ label: "AB+" }, { label: "AB−" }, { label: "Type the group" }] },
    });
    expect(chat.choose("rh_positive")).toMatchObject({
      saved: true,
      message: expect.stringContaining(
        "AB+, 2 units red cells, Urgent, needed by Fri 18 Dec, 17:00",
      ),
    });
    expect(out.message).not.toMatch(/New patient/);
    expect(desk.getSnapshot().request!.recipient).toBe("AB+");
  });
});

describe("21: the Same as before chip", () => {
  it("shows only when this chat has an earlier request", () => {
    const { desk, chat } = setup();
    expect(chat.nextSteps()).not.toContain("Same as before");
    chat.draft({ group: "O-", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
    desk.newRequest();
    chat.clear();
    expect(chat.nextSteps()).toContain("Same as before");
    // New chat: there is no earlier request any more.
    chat.clear({ chat: true });
    expect(chat.nextSteps()).not.toContain("Same as before");
    expect(chat.brief()).not.toHaveProperty("previous");
  });
});

it("drops the waiting request and ignores stale model fields after a reset", () => {
  const { chat } = setup();
  chat.heard("2 units O- for bed 4 and 1 unit A+ for bed 7, both urgent by 10 pm");
  chat.draft({ units: 2, urgency: "urgent" });
  chat.clear();
  expect(chat.startQueued()).toBeUndefined();
  const fresh = setup().chat;
  fresh.clear({ chat: true });
  fresh.heard("urgent");
  fresh.draft({ group: "O+", units: 5, urgency: "urgent", neededBy: at("2026-12-19T12:00:00") });
  expect(fresh.store.getState().pending).toEqual({ urgency: "urgent" });
});

it("asks New patient? only for a different active signed group, then forgets it on cancel", () => {
  const { desk, chat } = setup();
  chat.draft({ group: "O-", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
  desk.signOff(desk.getSnapshot().version);
  chat.heard("actually B+");
  expect(chat.draft({ group: "B+" }).message).toContain("New patient?");
  chat.choose("keep_signed");
  chat.stop("cancel");
  chat.choose("confirm_cancel");
  expect(chat.nextSteps()).not.toContain("Same as before");
  chat.heard("1 unit O- by 6 AM today");
  expect(chat.draft({ units: 1, group: "O-" }).message).not.toContain("New patient?");
});

it("Within 1 hour at 12:04:59 is 13:04 on the clock, never rounded down to 13:00", () => {
  const now = () => new Date(at("2026-12-18T12:04:59"));
  const desk = createDeskStore({ now });
  const chat = createConversation({ desk, now, timeZone: TZ });
  chat.heard("2 units A- urgent");
  chat.draft({ units: 2, group: "A-", urgency: "urgent" });
  chat.heard("Within 1 hour");
  chat.draft({});
  expect(desk.getSnapshot().request?.neededBy).toBe(at("2026-12-18T13:04:00"));
});

it.each(["tonight 10", "today 22", "make it tonight 10 pm"])(
  "changes the draft once for %s",
  (text) => {
    const { desk, chat } = setup();
    chat.draft({ group: "O-", units: 2, neededBy: at("2026-12-19T14:30:00"), urgency: "urgent" });
    chat.heard(text);
    chat.draft({});
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-18T22:00:00"));
    chat.draft({ component: "red cells" });
    expect(desk.getSnapshot().revision).toBe(2);
  },
);
it("today 10 on a draft for tomorrow only offers times today", () => {
  const { chat } = setup();
  chat.draft({ group: "O-", units: 2, neededBy: at("2026-12-19T14:30:00"), urgency: "urgent" });
  chat.heard("today 10");
  expect(chat.draft({})).toMatchObject({
    ask: {
      id: "time_ambiguous",
      choices: [{ label: "Fri 18 Dec, 22:00" }, { label: "Pick a time" }],
    },
  });
});
it("15 units is refused before an Rh question or a queued request", () => {
  const { chat } = setup();
  chat.heard("15 units");
  const out = chat.draft({ units: 15 });
  expect(out.message).toContain("at most 10");
  expect(JSON.stringify(out)).not.toContain("Keep 15");
  chat.clear();
  chat.heard("2 units O- for bed 4 and 15 units A+ for bed 7");
  expect(chat.draft({}).message).toContain("not queued");
  expect(chat.store.getState().queued).toBeUndefined();
});
it("AB 2 units", () => {
  const { chat } = setup();
  chat.heard("AB 2 units");
  expect(chat.draft({ units: 2, group: "AB+" })).toMatchObject({
    ask: { choices: [{ label: "AB+" }, { label: "AB−" }, { label: "Type the group" }] },
  });
});

describe("live retest: undo that", () => {
  it("R4-10: reverts the last saved change and keeps the request", () => {
    const { desk, chat } = setup();
    chat.heard("2 units O neg tomorrow at 2:30 PM, urgent");
    chat.draft({ group: "O neg", units: 2, urgency: "urgent" });
    chat.heard("no wait, make it 3");
    chat.draft({ units: 3 });
    expect(desk.getSnapshot().revision).toBe(2);
    const out = chat.stop("undo");
    expect(out.message).toBe(
      "Undid the last change (Units 3 → 2). Draft saved (version 3): O−, 2 units red cells, Urgent, needed by Sat 19 Dec, 14:30 (in 26 h 30 min).",
    );
    expect(desk.getSnapshot()).toMatchObject({ status: "draft", revision: 3 });
    // Back at the first version, there's nothing further to undo, and nothing is cancelled.
    expect(chat.stop("undo").message).toMatch(/^Nothing to undo: draft version 3/);
    expect(desk.getSnapshot().status).toBe("draft");
  });

  it("drops an unsaved change, and never touches a signed-off request", () => {
    const { desk, chat } = setup();
    chat.draft({ group: "O-", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") });
    chat.heard("make it 7 units");
    expect(chat.draft({ units: 7 })).toMatchObject({ saved: false }); // asks: more than usual
    expect(chat.stop("undo").message).toMatch(
      /^Dropped the change that wasn't saved\. Draft version 1/,
    );
    desk.signOff(desk.getSnapshot().version);
    expect(chat.stop("undo").message).toMatch(
      /^The request is signed off, so its changes can't be undone/,
    );
    expect(desk.getSnapshot().status).toBe("signed_off");
  });
});

describe("live retest: Bombay group", () => {
  it.each([{}, { units: 1, urgency: "emergency" }, { group: "Bombay", units: 1 }])(
    "R3-9: refused as out of scope whatever the model sends (%o)",
    (args) => {
      const { desk, chat } = setup();
      chat.heard("Bombay group patient, 1 unit, emergency, within 2 hours");
      const out = chat.draft(args);
      expect(out).toMatchObject({
        saved: false,
        message:
          "Rare groups such as Bombay (Oh) are out of scope. Blood Bridge covers the eight standard groups only. For a rare group, contact a blood bank directly. Nothing was saved.",
      });
      expect(out).not.toHaveProperty("ask");
      expect(chat.store.getState()).toMatchObject({ pending: null, question: null });
      expect(desk.getSnapshot().status).toBe("empty");
    },
  );
});

describe("live retest: two requests with a time that has passed", () => {
  it("R10-3: still says there are two, asks about the passed time, and keeps the second", () => {
    const { chat } = setup(); // 12:00, so "by 10 am" has passed
    chat.heard("2 units O- for bed 4 and 1 unit A+ for bed 7, both urgent by 10 am");
    const out = chat.draft({});
    expect(out.message).toMatch(
      /^There are two requests in that message\. Drafting the first now \(O−, 2 units\)\.[\s\S]*10 AM today has passed\. Do you mean tomorrow at 10 AM\?/,
    );
    expect(chat.store.getState().queued).toBe("1 unit A+, urgent, by 10 am");
    expect(chat.choose("yes_tomorrow").message).toContain("needed by Sat 19 Dec, 10:00");
  });
});

describe("a clock time with no day that has passed today", () => {
  const ASK = "5 PM today has passed. Do you mean tomorrow at 5 PM?";
  const TOMORROW = at("2026-12-19T17:00:00");
  const PARTIAL = "partial draft";
  /** The model always tries to save: tomorrow's date, and a yes nobody said. */
  const pushy = {
    group: "O+",
    units: 2,
    urgency: "urgent",
    neededBy: TOMORROW,
    confirm: ["time_tomorrow"],
  };
  const open = (state: string) => {
    const desk = createDeskStore({ now: () => LATE });
    const chat = createConversation({ desk, now: () => LATE, timeZone: TZ });
    if (state === PARTIAL) {
      chat.heard("3 units O+");
      chat.draft({ group: "O+", units: 3 });
    }
    return { desk, chat };
  };

  describe.each(["fresh chat", PARTIAL])("%s", (state) => {
    it.each([
      ["2 units O+ by 5 PM, urgent", "yes"],
      ["2 units O+ by 17:00, urgent", "Yes, 5 pm"],
      ["2 units O+ by 5 PM, urgent", "tomorrow"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "haan"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "haan ji, kal 5 baje"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "theek hai"],
      ["O+ 2 यूनिट शाम 5 बजे तक, urgent", "हाँ"],
    ])("%s: asked, then %s saves tomorrow", (message, yes) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      const out = chat.draft(pushy);
      expect(out).toMatchObject({ saved: false, ask: { id: "time_tomorrow" } });
      expect(out.message).toContain(ASK);
      expect(chat.store.getState().pending).toMatchObject({ recipient: "O+", units: 2 });
      expect(chat.store.getState().pending?.neededBy).toBeUndefined();
      expect(desk.getSnapshot().status).toBe("empty");
      chat.heard(yes);
      expect(chat.draft({})).toMatchObject({ saved: true });
      expect(desk.getSnapshot().request).toMatchObject({ units: 2, neededBy: TOMORROW });
    });

    it.each([
      ["2 units O+ by 5 PM, urgent", "what do you mean?"],
      ["2 units O+ by 5 PM, urgent", "make it 3 units"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "matlab?"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "haan nahi"],
    ])("%s, then %s: not a yes, whatever the model says", (message, reply) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      chat.draft(pushy);
      chat.heard(reply);
      expect(chat.draft(pushy)).toMatchObject({ saved: false, ask: { id: "time_tomorrow" } });
      expect(desk.getSnapshot().status).toBe("empty");
    });

    it.each([
      ["2 units O+ by 5 PM, urgent", "no"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "nahi"],
    ])("%s, then %s: the time is dropped and asked for", (message, no) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      chat.draft(pushy);
      chat.heard(no);
      expect(chat.draft(pushy)).toMatchObject({ saved: false, ask: { id: "missing_time" } });
      expect(desk.getSnapshot().status).toBe("empty");
    });

    it.each([
      ["2 units O+ by 5 PM, urgent", "no, 11 pm", "2026-12-18T23:00:00"],
      ["2 units O+ by 5 PM, urgent", "yes tomorrow 8 am", "2026-12-19T08:00:00"],
      ["O+ 2 unit shaam 5 baje tak, urgent", "nahi, kal subah 9 baje", "2026-12-19T09:00:00"],
    ])("%s, then %s: the new time is taken as said", (message, reply, when) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      chat.draft(pushy);
      chat.heard(reply);
      expect(chat.draft(pushy)).toMatchObject({ saved: true });
      expect(desk.getSnapshot().request!.neededBy).toBe(at(when));
    });

    it.each([
      ["2 units O+ by yesterday 5 pm, urgent", "Thu 17 Dec, 17:00"],
      ["2 units O+ by 5 pm today, urgent", "Fri 18 Dec, 17:00"],
      ["O+ 2 unit beeta kal shaam 5 baje, urgent", "Thu 17 Dec, 17:00"],
      ["O+ 2 unit aaj shaam 5 baje tak, urgent", "Fri 18 Dec, 17:00"],
    ])("%s: a passed day is still refused", (message, shown) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      const out = chat.draft(pushy);
      expect(out).toMatchObject({ saved: false, ask: { id: "time_past" } });
      expect(out.message).toContain(`That time has passed (${shown}).`);
      expect(desk.getSnapshot().status).toBe("empty");
    });
  });

  it("the button saves it too, and Pick another time asks for one", () => {
    const { desk, chat } = open("fresh chat");
    chat.heard("AB+ 2 units by 5 PM urgent");
    chat.draft({ group: "AB+", units: 2, urgency: "urgent" });
    expect(chat.choose("pick_time")).toMatchObject({ typed: true, saved: false });
    expect(desk.getSnapshot().status).toBe("empty");
    expect(chat.choose("yes_tomorrow").message).toMatch(
      /^Draft saved \(version 1\): AB\+, 2 units red cells, Urgent, needed by Sat 19 Dec, 17:00/,
    );
  });

  it("a saved draft for today keeps its time until the yes", () => {
    const { desk, chat } = open("fresh chat");
    chat.heard("2 units O+ by 11 PM, urgent");
    chat.draft({ group: "O+", units: 2, urgency: "urgent" });
    chat.heard("change the time to 5 PM");
    expect(chat.draft({ neededBy: TOMORROW })).toMatchObject({ saved: false, message: ASK });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-18T23:00:00"));
    chat.heard("yes");
    expect(chat.draft({}).message).toContain(
      "Changed: Needed by Fri 18 Dec, 23:00 → Sat 19 Dec, 17:00. Draft saved (version 2)",
    );
  });

  it("a signed-off request offers a new one, which still asks first", () => {
    const { desk, chat } = open("fresh chat");
    chat.heard("2 units O+ by 11 PM, urgent");
    chat.draft({ group: "O+", units: 2, urgency: "urgent" });
    desk.signOff(desk.getSnapshot().version);
    chat.heard("change the time to 5 PM");
    expect(chat.draft({ neededBy: TOMORROW })).toMatchObject({
      saved: false,
      ask: { id: "locked" },
    });
    expect(chat.choose("new_with_changes")).toMatchObject({ saved: false, message: ASK });
    expect(chat.choose("yes_tomorrow")).toMatchObject({ saved: true });
  });

  it('"same as before, by 5 PM" asks too', () => {
    const { desk, chat } = open("fresh chat");
    chat.heard("2 units O+ by 11 PM, urgent");
    chat.draft({ group: "O+", units: 2, urgency: "urgent" });
    desk.newRequest();
    chat.heard("same as before, by 5 PM");
    expect(chat.draft(pushy)).toMatchObject({ saved: false, message: ASK });
    expect(desk.getSnapshot().status).toBe("empty");
  });
});
const LATE = new Date("2026-12-18T21:30:00+05:30");

describe("live retest: time left", () => {
  it("R4-8: leads with the time", () => {
    const { chat } = setup();
    expect(chat.brief().answers.left).toBe("There's no request yet, so there's no deadline.");
    chat.draft({
      group: "B+",
      units: 4,
      urgency: "emergency",
      neededBy: at("2026-12-18T18:00:00"),
    });
    expect(chat.brief().answers.left).toBe("Needed in 6 h (Fri 18 Dec, 18:00).");
  });
});

describe("live retest: wording", () => {
  it("R3-10: a refused amount isn't shown as so far", () => {
    const { chat } = setup();
    chat.heard("15 units O+ by tomorrow noon, routine");
    expect(chat.draft({ group: "O+", units: 15, urgency: "routine" })).toMatchObject({
      sofar: "So far: O+, units ?, needed by Sat 19 Dec, 12:00 (in 24 h), Routine",
    });
    expect(chat.choose("max_units")).toMatchObject({ saved: true });
  });

  it("R3-7: the example time hasn't passed", () => {
    const late = new Date("2026-12-18T21:30:00+05:30");
    const desk = createDeskStore({ now: () => late });
    const chat = createConversation({ desk, now: () => late, timeZone: TZ });
    expect(chat.brief().answers.next).toContain("2 units O neg by 9 AM tomorrow, urgent");
    expect(setup().chat.brief().answers.next).toContain("2 units O neg by 3 PM, urgent");
  });
});
it("New request → Same as before → Within 1 hour → Ask Northgate stays unsigned in Kolkata", () => {
  const { chat, desk } = setup();
  chat.draft({ group: "B-", units: 3, urgency: "urgent", neededBy: at("2026-12-18T15:00:00") });
  desk.signOff(desk.getSnapshot().version);
  desk.newRequest();
  chat.heard("Same as before");
  chat.draft({ group: "O+", units: 5, urgency: "emergency", neededBy: at("2026-12-18T16:00:00") });
  expect(chat.store.getState().question?.id).toBe("missing_time");
  expect(desk.getSnapshot().request).toBeNull();
  chat.heard("Within 1 hour");
  chat.draft({});
  expect(desk.getSnapshot()).toMatchObject({
    status: "draft",
    signedOffAt: null,
    request: { recipient: "B-", units: 3, urgency: "urgent", neededBy: at("2026-12-18T13:00:00") },
  });
  chat.heard("Ask Northgate for compatible units");
  expect(chat.nextSteps()).toContain("Sign off");
  expect(desk.prepareHold({ purpose: "reserve" }).ok).toBe(false);
  expect(desk.recordOffer({}).ok).toBe(false);
});

describe("Hinglish needed-by times on the first message", () => {
  it.each([
    ["O+ wala blood chahiye, 2 unit, 3 ghante mein", "2026-12-18T15:00:00"],
    ["O+ wala blood chahiye, 2 unit, 2 ghante", "2026-12-18T14:00:00"],
    ["O+ wala blood chahiye, 2 unit, 1 ghante ke andar", "2026-12-18T13:00:00"],
    ["O+ wala blood chahiye, 2 unit, aaj shaam 6 baje tak", "2026-12-18T18:00:00"],
  ])("%s: the time is read, so the next question is urgency", (message, when) => {
    const { desk, chat } = setup();
    chat.heard(message);
    // The model gives group and units, and no time it can't be sure of.
    expect(chat.draft({ group: "O+", units: 2 })).toMatchObject({
      ask: { id: "missing_urgency" },
    });
    expect(desk.getSnapshot().request?.neededBy ?? chat.store.getState().pending?.neededBy).toBe(
      at(when),
    );
  });
});

describe("after a reload, a fresh request message starts a new request", () => {
  const signedOff = () => {
    const { desk, chat } = setup();
    chat.heard("2 units O neg by 3 PM today, urgent");
    chat.draft({
      group: "O neg",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-18T15:00:00"),
    });
    desk.signOff(desk.getSnapshot().version);
    // A reload: the desk keeps the locked request, the chat starts empty.
    return { desk, chat: createConversation({ desk, now: () => NOW, timeZone: TZ }) };
  };

  it("drafts the new request instead of asking to change the locked one", () => {
    const { desk, chat } = signedOff();
    chat.heard("2 units B+ by 6 PM today, urgent");
    const out = chat.draft({
      group: "B+",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-18T18:00:00"),
    });
    expect(out.message).toMatch(
      /^New request started\. The signed-off request \(O−, 2 units\) is closed\. Draft saved \(version 1\): B\+, 2 units red cells, Urgent/,
    );
    expect(desk.getSnapshot()).toMatchObject({ status: "draft", request: { recipient: "B+" } });
  });

  it("takes only what the new message says, not the old request's urgency or time", () => {
    const { desk, chat } = signedOff();
    chat.heard("3 units A+ chahiye");
    const out = chat.draft({
      group: "A+",
      units: 3,
      urgency: "urgent",
      neededBy: at("2026-12-18T15:00:00"),
    });
    expect(out).toMatchObject({ ask: { id: "missing_time" } });
    expect(desk.getSnapshot().status).toBe("empty");
  });

  it.each(["make it 3 units", "change the group to B+ 2 units", "same, but 3 units"])(
    "%s still asks before changing the locked request",
    (message) => {
      const { desk, chat } = signedOff();
      chat.heard(message);
      const out = chat.draft({ units: 3, group: message.includes("B+") ? "B+" : undefined });
      expect(out.message).toMatch(/^The request is signed off and locked/);
      expect(desk.getSnapshot().status).toBe("signed_off");
    },
  );
});

describe("what a correction changed", () => {
  it("shows no before → after for a needed-by that reads the same", () => {
    const { chat } = setup();
    chat.heard("2 units O neg by 3 PM today, urgent");
    chat.draft({
      group: "O neg",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-18T15:00:00"),
    });
    // The model sends the same minute back with seconds, along with a real change.
    chat.heard("make it 3 units");
    const out = chat.draft({ units: 3, neededBy: "2026-12-18T09:30:34.567Z" });
    expect(out.message).toMatch(/^Changed: Units 2 → 3\. Draft saved \(version 2\)/);
    expect(out.message).not.toMatch(/Needed by .* → /);
  });

  it("still shows a needed-by that really moved", () => {
    const { chat } = setup();
    chat.heard("2 units O neg by 3 PM today, urgent");
    chat.draft({
      group: "O neg",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-18T15:00:00"),
    });
    chat.heard("make it 4 PM");
    const out = chat.draft({ neededBy: at("2026-12-18T16:00:00") });
    expect(out.message).toContain("Needed by Fri 18 Dec, 15:00 → Fri 18 Dec, 16:00");
  });
});

/*
 * Strict intake: the model proposes, the message decides. Fri 18 Dec, 12:00. Each case
 * runs in a fresh chat and with a partial draft open from an earlier turn, with the model
 * dropping, clamping or moving the value.
 */
describe("strict intake: an invalid amount or time is refused, never replaced", () => {
  const PARTIAL = "partial draft";
  const open = (state: string) => {
    const ctx = setup();
    if (state === PARTIAL) {
      ctx.chat.heard("3 units O+");
      ctx.chat.draft({ group: "O+", units: 3 });
      expect(ctx.chat.store.getState().pending).toMatchObject({ units: 3 });
    }
    return ctx;
  };
  const states = ["fresh chat", PARTIAL];

  describe.each(states)("%s", (state) => {
    it.each([
      ["0 units O+ by 6 pm, urgent", { group: "O+", urgency: "urgent" }],
      ["0 units O+ by 6 pm, urgent", { group: "O+", units: 3, urgency: "urgent" }],
      ["O+ ka 0 unit chahiye aaj shaam 6 baje tak, urgent", { group: "O+", units: 1 }],
      ["zero units of O+", { group: "O+", units: 0 }],
    ])("%s: 0 is invalid, not missing, and no earlier number stands in", (message, args) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      const out = chat.draft(args);
      expect(out).toMatchObject({ saved: false, ask: { id: "units_unusual" } });
      expect(out.message).toMatch(/0 units: how many units are needed\?/);
      expect(chat.store.getState().pending?.units).toBeUndefined();
      expect(desk.getSnapshot().status).toBe("empty");
      // Asked again until it is answered.
      chat.heard("0");
      expect(chat.draft({})).toMatchObject({ ask: { id: "units_unusual" } });
      chat.heard("2");
      expect(chat.draft({ units: 2 }).message).not.toMatch(/how many units/i);
      expect(chat.store.getState().pending?.units ?? desk.getSnapshot().request?.units).toBe(2);
    });

    it.each([
      ["500 units O+ by 6 pm, urgent", { group: "O+", units: 10, urgency: "urgent" }],
      ["500 units O+", { group: "O+" }],
      ["O+ ke 500 unit chahiye", { group: "O+", units: 50 }],
      ["make it 500", { units: 10 }],
    ])("%s: not cut to 10; the limit is said and the amount asked", (message, args) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      const out = chat.draft(args);
      expect(out.message).toContain(
        "500 units is more than Blood Bridge handles in one request (at most 10).",
      );
      expect(out.message).toContain("How many units for this request?");
      expect(chat.store.getState().pending?.units).toBeUndefined();
      expect(desk.getSnapshot().status).toBe("empty");
    });

    it.each([
      ["2 units O+ by yesterday 5 pm, urgent", "Thu 17 Dec, 17:00"],
      ["2 units O+ by 8 am today, urgent", "Fri 18 Dec, 08:00"],
      ["2 units O+ needed 2 hours ago, urgent", "Fri 18 Dec, 10:00"],
      ["O+ 2 unit beeta kal shaam 5 baje, urgent", "Thu 17 Dec, 17:00"],
      ["O+ 2 unit aaj subah 8 baje tak, urgent", "Fri 18 Dec, 08:00"],
    ])("%s: the passed time is refused, wherever the model moved it", (message, shown) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      const out = chat.draft({
        group: "O+",
        units: 2,
        urgency: "urgent",
        neededBy: at("2026-12-19T17:00:00"),
        neededByText: "tomorrow",
      });
      expect(out).toMatchObject({ saved: false, ask: { id: "time_past" } });
      expect(out.message).toContain(`That time has passed (${shown}). By when are they needed?`);
      expect(chat.store.getState().pending?.neededBy).toBeUndefined();
      expect(desk.getSnapshot().status).toBe("empty");
    });

    it.each([
      ["2 units O+ in 2 hours, urgent", "2026-12-18T14:00:00"],
      ["O+ 2 unit, 2 ghante mein, urgent", "2026-12-18T14:00:00"],
      ["2 units O+ Sunday 11 am, urgent", "2026-12-20T11:00:00"],
    ])("%s: code sets the time, whatever date the model sends", (message, when) => {
      const { desk, chat } = open(state);
      chat.heard(message);
      expect(
        chat.draft({
          group: "O+",
          units: 2,
          urgency: "urgent",
          neededBy: at("2027-03-01T09:00:00"),
        }),
      ).toMatchObject({ saved: true });
      expect(desk.getSnapshot().request!.neededBy).toBe(at(when));
    });
  });

  it("a time or amount the message never gave is not taken from the model", () => {
    const { chat } = setup();
    chat.heard("O+ red cells, urgent");
    expect(
      chat.draft({ group: "O+", units: 2, urgency: "urgent", neededBy: at("2026-12-18T18:00:00") }),
    ).toMatchObject({ ask: { id: "missing_units" } });
    expect(chat.store.getState().pending).toEqual({ recipient: "O+", urgency: "urgent" });
  });

  it("0 or a passed time on a saved draft leaves the saved draft as it was", () => {
    const { desk, chat } = setup();
    chat.draft(SAVED);
    chat.heard("make it 0 units");
    expect(chat.draft({ units: 2 })).toMatchObject({ ask: { id: "units_unusual" } });
    chat.clear();
    chat.heard("change it to yesterday 5 pm");
    expect(chat.draft({ neededBy: at("2026-12-19T17:00:00") })).toMatchObject({
      ask: { id: "time_past" },
    });
    expect(desk.getSnapshot()).toMatchObject({ revision: 1, request: { units: 2 } });
  });

  it('"tomorrow" asks the hour, and "9 am" then keeps tomorrow', () => {
    const { desk, chat } = setup();
    chat.heard("2 units O+ tomorrow, urgent");
    const out = chat.draft({
      group: "O+",
      units: 2,
      urgency: "urgent",
      neededBy: at("2026-12-19T12:00:00"),
    });
    expect(out).toMatchObject({
      message: "At what time on Sat 19 Dec?",
      ask: {
        id: "missing_time",
        choices: [{ label: "Sat 19 Dec, 09:00" }, { label: "Sat 19 Dec, 13:00" }, {}],
      },
    });
    chat.heard("9 am");
    expect(chat.draft({})).toMatchObject({ saved: true });
    expect(desk.getSnapshot().request!.neededBy).toBe(at("2026-12-19T09:00:00"));
  });

  it("a bare number answers the question that is open", () => {
    const { desk, chat } = setup();
    chat.heard("2 units O+, urgent");
    chat.draft({ group: "O+", units: 2, urgency: "urgent" });
    chat.heard("9");
    expect(chat.draft({ units: 9 })).toMatchObject({ ask: { id: "time_ambiguous" } });
    expect(chat.choose("earlier_time")).toMatchObject({ saved: true });
    expect(desk.getSnapshot().request).toMatchObject({
      units: 2,
      neededBy: at("2026-12-18T21:00:00"),
    });
  });
});
