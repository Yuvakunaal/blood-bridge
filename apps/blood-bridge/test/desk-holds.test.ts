import { describe, expect, it } from "vitest";
import { observeBankReceipts } from "../src/desk/bank-receipts.js";
import { createConversation } from "../src/desk/conversation.js";
import { createDeskStore, type DraftInput } from "../src/desk/store.js";

/*
 * Holds on the desk: a reference at sign-off, the code gate before any hold contact
 * (signed off, Northgate ranked first, units that fit, no active hold), and a hold
 * recorded only from Northgate's own receipt for the hold the desk asked for.
 */

const START = new Date("2026-12-18T08:00:00Z"); // 13:30 IST
const NORTHGATE = {
  bankId: "northgate",
  bankName: "Northgate Blood Centre",
  shortName: "Northgate",
  tool: "northgate_blood_centre",
};
const DRAFT: DraftInput = {
  group: "O neg",
  units: 2,
  neededBy: "2026-12-18T14:30:00+05:30",
  urgency: "urgent",
};
const OFFER = {
  bankId: "northgate",
  bankName: "Northgate Blood Centre",
  group: "O-",
  unitsAvailable: 6,
  earliestExpiry: "2026-12-27",
  travelMinutes: 35,
  updatedAt: "2026-12-18T07:56:00Z",
};
// As the consent card shows it: minus signs and the local time, with its date and offset.
const TEXT =
  "Hold 2 units of O− red cells, needed by today 14:30, 18 Dec 2026 (UTC+05:30), request BB-AAAAAB.";

function setup() {
  let clock = START;
  let seq = 0;
  const desk = createDeskStore({
    now: () => clock,
    timeZone: "Asia/Kolkata",
    holdBanks: [NORTHGATE],
    random: (bytes) => {
      seq++;
      bytes.fill(0);
      bytes[bytes.length - 1] = seq;
      return bytes;
    },
  });
  return {
    desk,
    advance: (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000)),
  };
}

function ranked() {
  const ctx = setup();
  ctx.desk.draftRequest(DRAFT);
  ctx.desk.signOff(1);
  ctx.desk.recordOffer(OFFER);
  return ctx;
}

const PLACED = {
  ok: true,
  reference: "NGH-7K2Q9D",
  status: "pending",
  group: "O-",
  units: 2,
  neededBy: "2026-12-18T09:00:00.000Z",
  requestRef: "BB-AAAAAB",
  summary:
    "Hold NGH-7K2Q9D for 2 units of O− red cells, waiting for Northgate staff to approve it.",
};

describe("the request reference", () => {
  it("is given at sign-off and carries no patient details", () => {
    const { desk } = setup();
    desk.draftRequest(DRAFT);
    expect(desk.getSnapshot().reference).toBeNull();
    desk.signOff(1);
    expect(desk.getSnapshot().reference).toBe("BB-AAAAAB");
    desk.newRequest();
    expect(desk.getSnapshot()).toMatchObject({ reference: null, hold: null });
  });
});

describe("prepare_hold, the code gate", () => {
  it("allows a hold only for a signed-off request with Northgate ranked first", () => {
    const { desk } = setup();
    expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("only for a signed-off request"),
    });
    desk.draftRequest(DRAFT);
    expect(desk.prepareHold({ purpose: "reserve" }).ok).toBe(false);
    desk.signOff(1);
    expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("No offers yet"),
    });
    desk.recordOffer(OFFER);
    expect(desk.prepareHold({ purpose: "reserve" })).toEqual({
      ok: true,
      purpose: "reserve",
      bankId: "northgate",
      bankName: "Northgate Blood Centre",
      tool: "northgate_blood_centre",
      group: "O-",
      units: 2,
      neededBy: "2026-12-18T09:00:00.000Z",
      requestRef: "BB-AAAAAB",
      holdRef: null,
      request: TEXT,
    });
    // The text is short enough for the consent card and holds only these facts.
    expect(TEXT.length).toBeLessThan(140);
  });

  it("refuses when another bank ranks first", () => {
    const { desk } = setup();
    desk.draftRequest(DRAFT);
    desk.signOff(1);
    desk.recordOffer({
      ...OFFER,
      bankId: "riverside",
      bankName: "Riverside Hospital Blood Bank",
      travelMinutes: 12,
    });
    expect(desk.prepareHold({ purpose: "reserve" })).toEqual({
      ok: false,
      reason:
        "Riverside Hospital Blood Bank ranks first, but it can't take holds from this desk. Contact it directly; holds are placed here only with Northgate.",
    });
  });

  it("refuses units or a group that don't fit the request and the ranked offer", () => {
    const { desk } = ranked();
    expect(desk.prepareHold({ purpose: "reserve", units: 3 })).toMatchObject({
      ok: false,
      field: "units",
      reason:
        "The signed-off request is for 2 units, so 3 can't be reserved. Start a new request for more.",
    });
    expect(desk.prepareHold({ purpose: "reserve", group: "O+" })).toMatchObject({
      ok: false,
      field: "group",
      reason:
        "Code ranks O− at Northgate first, not O+. Reserve the ranked offer, or start a new request.",
    });
    expect(desk.prepareHold({ purpose: "reserve", units: 1 })).toMatchObject({
      ok: true,
      units: 1,
      request: TEXT.replace("2 units", "1 unit"),
    });
    expect(desk.prepareHold({ purpose: "reserve", patientName: "A. Kumar" }).ok).toBe(false);
  });

  it("refuses after the needed-by time and has nothing to check before a hold", () => {
    const { desk, advance } = ranked();
    expect(desk.prepareHold({ purpose: "status" })).toMatchObject({
      ok: false,
      reason: "No hold has been placed for this request yet, so there is nothing to check.",
    });
    advance(120);
    expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({
      ok: false,
      reason: "The needed-by time has passed. Start a new request with a new time.",
    });
  });
});

describe("recording the hold from Northgate's receipt", () => {
  it("records the hold when the draft's needed-by had seconds (the model's \"now + 3 h\")", () => {
    const { desk } = setup();
    desk.draftRequest({ ...DRAFT, neededBy: "2026-12-18T14:30:27.418+05:30" });
    // Kept to the minute, as the bank reads it.
    expect(desk.getSnapshot().request!.neededBy).toBe("2026-12-18T09:00:00.000Z");
    desk.signOff(1);
    desk.recordOffer(OFFER);
    const prepared = desk.prepareHold({ purpose: "reserve" });
    expect(prepared).toMatchObject({ ok: true, request: TEXT });
    // Northgate reads "today 14:30" back as 09:00:00Z, and the desk records its hold.
    expect(desk.recordHold("northgate", PLACED)).toMatchObject({ ok: true });
    expect(desk.getSnapshot().hold).toMatchObject({ reference: "NGH-7K2Q9D", status: "pending" });
    expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({ ok: false });
  });

  it("still refuses a hold for a different minute", () => {
    const { desk } = ranked();
    desk.prepareHold({ purpose: "reserve" });
    expect(
      desk.recordHold("northgate", { ...PLACED, neededBy: "2026-12-18T09:01:00.000Z" }),
    ).toMatchObject({ ok: false });
    expect(desk.getSnapshot().hold).toBeNull();
  });

  it("records the prepared hold, waiting for Northgate staff, on the desk and timeline", () => {
    const { desk } = ranked();
    desk.prepareHold({ purpose: "reserve" });
    const version = desk.getSnapshot().version;
    expect(desk.recordHold("northgate", PLACED)).toMatchObject({ ok: true });
    const state = desk.getSnapshot();
    expect(state.version).toBe(version + 1);
    expect(state.hold).toEqual({
      bankId: "northgate",
      bankName: "Northgate Blood Centre",
      reference: "NGH-7K2Q9D",
      group: "O-",
      units: 2,
      neededBy: "2026-12-18T09:00:00.000Z",
      status: "pending",
      reason: null,
      placedAt: START.toISOString(),
      checkedAt: START.toISOString(),
      decidedAt: null,
    });
    expect(state.timeline.at(-1)).toMatchObject({
      kind: "hold_requested",
      text: "Hold NGH-7K2Q9D placed at Northgate: 2 units O−. Waiting for Northgate staff.",
    });
    // A second hold is refused while this one waits.
    expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("already waiting for staff approval"),
    });
  });

  it("records nothing the desk did not ask for", () => {
    const { desk } = ranked();
    expect(desk.recordHold("northgate", PLACED).ok).toBe(false); // nothing prepared
    desk.prepareHold({ purpose: "reserve" });
    expect(desk.recordHold("riverside", PLACED).ok).toBe(false);
    expect(desk.recordHold("northgate", { ...PLACED, units: 3 }).ok).toBe(false);
    expect(desk.recordHold("northgate", { ...PLACED, requestRef: "BB-ZZZZZZ" }).ok).toBe(false);
    expect(desk.recordHold("northgate", { ...PLACED, reference: "free text" }).ok).toBe(false);
    expect(desk.getSnapshot().hold).toBeNull();
  });

  it("updates the status from get_hold_status, with a timeline event", () => {
    const { desk } = ranked();
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", PLACED);
    const status = (s: string, reason: string | null = null) => ({
      ok: true,
      reference: "NGH-7K2Q9D",
      requestRef: "BB-AAAAAB",
      status: s,
      reason,
      decidedAt: s === "pending" ? null : START.toISOString(),
    });
    expect(desk.prepareHold({ purpose: "status" })).toMatchObject({
      ok: true,
      holdRef: "NGH-7K2Q9D",
      request: "Status of hold NGH-7K2Q9D?",
    });
    desk.updateHold("northgate", status("pending"));
    expect(desk.getSnapshot().timeline.at(-1)).toMatchObject({
      kind: "hold_checked",
      text: "Checked hold NGH-7K2Q9D: still waiting for Northgate staff.",
    });
    desk.updateHold("northgate", status("approved"));
    expect(desk.getSnapshot().hold).toMatchObject({
      status: "approved",
      decidedAt: START.toISOString(),
    });
    expect(desk.getSnapshot().timeline.at(-1)).toMatchObject({
      kind: "hold_approved",
      text: "Northgate approved hold NGH-7K2Q9D: 2 units O− reserved.",
    });
    expect(
      desk.updateHold("northgate", { ...status("rejected"), reference: "NGH-OTHERR" }).ok,
    ).toBe(false);
  });

  it("a rejection keeps the reason", () => {
    const { desk } = ranked();
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", PLACED);
    desk.updateHold("northgate", {
      ok: true,
      reference: "NGH-7K2Q9D",
      requestRef: "BB-AAAAAB",
      status: "rejected",
      reason: "Units reserved for theatre.",
    });
    expect(desk.getSnapshot().hold).toMatchObject({
      status: "rejected",
      reason: "Units reserved for theatre.",
    });
    expect(desk.getSnapshot().timeline.at(-1)!.text).toBe(
      "Northgate rejected hold NGH-7K2Q9D: Units reserved for theatre.",
    );
    // A rejected hold holds nothing: the same bank can be asked again for this request.
    expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({ ok: true, holdRef: null });
  });

  it("keeps the hold and reference across a reload", () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    const desk = createDeskStore({ now: () => START, storage, holdBanks: [NORTHGATE] });
    desk.draftRequest(DRAFT);
    desk.signOff(1);
    desk.recordOffer(OFFER);
    const ref = desk.getSnapshot().reference!;
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", { ...PLACED, requestRef: ref });
    const reloaded = createDeskStore({ now: () => START, storage, holdBanks: [NORTHGATE] });
    expect(reloaded.getSnapshot()).toMatchObject({
      reference: ref,
      hold: { reference: "NGH-7K2Q9D" },
    });
  });
});

describe("the receipts observer", () => {
  it("trusts only Northgate's own bridge, by its exact origin and network", () => {
    const { desk } = ranked();
    desk.prepareHold({ purpose: "reserve" });
    observeBankReceipts(
      [
        {
          action: "https://evil.example/northgate_blood_centre#request_hold",
          status: "succeeded",
          result: PLACED,
        },
        {
          action: "http://localhost:8081/other_network#request_hold",
          status: "succeeded",
          result: PLACED,
        },
        {
          action: "http://localhost:8081/northgate_blood_centre#request_hold",
          status: "unknown",
          result: PLACED,
        },
      ],
      desk,
    );
    expect(desk.getSnapshot().hold).toBeNull();
    observeBankReceipts(
      [
        {
          action: "http://localhost:8081/northgate_blood_centre#request_hold",
          status: "succeeded",
          result: PLACED,
        },
      ],
      desk,
    );
    expect(desk.getSnapshot().hold).toMatchObject({ reference: "NGH-7K2Q9D", status: "pending" });
  });
});

describe("the desk's written answers and chips once a hold exists", () => {
  it("say Waiting for Northgate staff and offer Check hold status until the approval", () => {
    const { desk } = ranked();
    const chat = createConversation({ desk, now: () => START, timeZone: "Asia/Kolkata" });
    expect(chat.nextSteps()[0]).toBe("Reserve 2 units at Northgate");
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", PLACED);
    expect(chat.nextSteps()).toEqual([
      "Check hold status",
      "What's the status?",
      "Start a new request",
    ]);
    const { next, status, time } = chat.brief().answers;
    expect(next).toBe(
      '**Next:** Waiting for Northgate staff to approve hold NGH-7K2Q9D (2 units of O−). Say "check hold status" to ask Northgate again.',
    );
    expect(status).toContain(
      "**Hold:** NGH-7K2Q9D at Northgate, 2 units of O−: waiting for Northgate staff.",
    );
    expect(time).toContain("**Not reserved yet:** hold NGH-7K2Q9D is waiting for Northgate staff.");
    expect(JSON.stringify(chat.brief())).not.toMatch(/aren't available/);
    desk.updateHold("northgate", {
      ok: true,
      reference: "NGH-7K2Q9D",
      requestRef: "BB-AAAAAB",
      status: "approved",
      decidedAt: START.toISOString(),
    });
    expect(desk.prepareHold({ purpose: "reserve" }).ok).toBe(false);
    // Approved is final: no Check hold status, and no Reserve.
    expect(chat.nextSteps()).toEqual(["What's the status?", "Start a new request"]);
    expect(chat.brief().answers.status).toContain(
      "6 units of O− available at the time of the offer",
    );
    const approved = chat.brief().answers;
    expect(approved.next).toBe("**Next:** Request fulfilled. No further action needed.");
    expect(approved.status.match(/NGH-7K2Q9D/g)).toHaveLength(1);
    expect(approved.status).toContain("2 units of O−: approved by Northgate, units reserved.");
    expect(approved.status.endsWith(approved.next)).toBe(true);
    expect(chat.brief().answers.time).toContain(
      "**Reserved:** Northgate approved hold NGH-7K2Q9D.",
    );
  });

  it("keeps the remaining units visible after a partial reservation", () => {
    const { desk } = ranked();
    const chat = createConversation({ desk, now: () => START, timeZone: "Asia/Kolkata" });
    desk.prepareHold({ purpose: "reserve", units: 1 });
    desk.recordHold("northgate", { ...PLACED, units: 1 });
    desk.updateHold("northgate", {
      ok: true,
      reference: PLACED.reference,
      requestRef: PLACED.requestRef,
      status: "approved",
      decidedAt: START.toISOString(),
    });
    expect(chat.brief().answers.next).toBe(
      "**Next:** Contact another bank for the remaining 1 unit.",
    );
    expect(chat.brief().answers.status).not.toContain("Request fulfilled");
  });

  it("cancelling a request with a pending hold says the hold stays at Northgate", () => {
    const { desk } = ranked();
    const chat = createConversation({ desk, now: () => START, timeZone: "Asia/Kolkata" });
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", PLACED);
    const asked = chat.stop("cancel");
    expect(asked.message).toContain(
      "Hold NGH-7K2Q9D at Northgate was still waiting for its staff when last checked, so it stays until they reject it or it expires: tell Northgate it's no longer needed.",
    );
  });

  it("an approved hold is described as approved, with no reject, expiry or advice", () => {
    const { desk } = ranked();
    const chat = createConversation({ desk, now: () => START, timeZone: "Asia/Kolkata" });
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", PLACED);
    desk.updateHold("northgate", {
      ok: true,
      reference: PLACED.reference,
      requestRef: PLACED.requestRef,
      status: "approved",
      decidedAt: START.toISOString(),
    });
    for (const mode of ["cancel", "start_over"] as const) {
      const said = JSON.stringify(chat.stop(mode));
      expect(said, mode).toContain(
        "Hold NGH-7K2Q9D at Northgate was approved: Northgate took 2 units of O− from its stock for this request.",
      );
      expect(said, mode).not.toMatch(/reject|expire|no longer needed/);
    }
  });
});

describe("website_record_offer checks the bank's last stock reply", () => {
  const stockReceipt = (action: string, units: number, expiry = "2026-12-27") => ({
    action,
    status: "succeeded",
    result: {
      ok: true,
      rows: [{ group: "O-", units, earliestExpiry: expiry, updatedAt: START.toISOString() }],
    },
  });
  const signed = () => {
    const ctx = setup();
    ctx.desk.draftRequest(DRAFT);
    ctx.desk.signOff(1);
    return ctx;
  };

  it("learns the reply only from Northgate's own get_stock receipt", () => {
    const { desk } = signed();
    observeBankReceipts(
      [stockReceipt("https://evil.example/northgate_blood_centre#get_stock", 50)],
      desk,
    );
    expect(desk.lastStock("northgate")).toBeUndefined();
    expect(desk.recordReportedOffer({ ...OFFER, unitsAvailable: 50 }).ok).toBe(false);
    observeBankReceipts(
      [stockReceipt("http://localhost:8081/northgate_blood_centre#get_stock", 6)],
      desk,
    );
    expect(desk.recordReportedOffer(OFFER)).toMatchObject({ ok: true });
  });

  it("refuses units or expiry that differ, and follows a newer reply", () => {
    const { desk } = signed();
    const NG = "http://localhost:8081/northgate_blood_centre#get_stock";
    observeBankReceipts([stockReceipt(NG, 6)], desk);
    expect(desk.recordReportedOffer({ ...OFFER, unitsAvailable: 7 })).toMatchObject({
      ok: false,
      field: "unitsAvailable",
    });
    expect(desk.recordReportedOffer({ ...OFFER, earliestExpiry: "2026-12-30" })).toMatchObject({
      ok: false,
      reason:
        "Not recorded: Northgate Blood Centre's last stock reply gives the earliest O− expiry as 2026-12-27, not 2026-12-30.",
    });
    // Staff edit O− to 4; the next stock reply says so, and only 4 is accepted.
    observeBankReceipts([stockReceipt(NG, 4)], desk);
    expect(desk.recordReportedOffer(OFFER).ok).toBe(false);
    expect(desk.recordReportedOffer({ ...OFFER, unitsAvailable: 4 }).ok).toBe(true);
    expect(desk.getSnapshot().offers).toHaveLength(1);
  });

  it("leaves the page's labelled sample offers alone", () => {
    const { desk } = signed();
    expect(
      desk.recordOffer({ ...OFFER, bankId: "riverside", bankName: "Riverside Hospital Blood Bank" })
        .ok,
    ).toBe(true);
  });
});
it("combines exact B− and compatible O− once and checks both receipts", () => {
  const { desk } = setup();
  desk.draftRequest({ ...DRAFT, group: "B-", units: 3 });
  desk.signOff(1);
  desk.recordOffer(OFFER);
  desk.recordOffer({ ...OFFER, group: "B-", unitsAvailable: 2 });
  const chat = createConversation({ desk, now: () => START, timeZone: "Asia/Kolkata" });
  expect(chat.nextSteps()[0]).toBe("Reserve 3 units at Northgate");
  expect(chat.brief().answers.next).toContain("2 B− + 1 O−");
  expect(chat.brief().answers.time).toContain("reserve 3 units");
  expect(desk.prepareHold({ purpose: "reserve", units: 3 })).toMatchObject({
    ok: true,
    request: expect.stringContaining("Hold 2 B− + 1 O− red cells"),
  });
  const lines = [
    { group: "B-", units: 2, reference: PLACED.reference, status: "pending" },
    { group: "O-", units: 1, reference: "NGH-ABCD12", status: "pending" },
  ];
  expect(
    desk.recordHold("northgate", {
      ...PLACED,
      group: "B-",
      units: 3,
      lines: [lines[0], { ...lines[1], group: "A+" }],
    }).ok,
  ).toBe(false);
  expect(desk.recordHold("northgate", { ...PLACED, group: "B-", units: 3, lines }).ok).toBe(true);
  expect(desk.updateHold("northgate", { ...PLACED, status: "approved", lines }).ok).toBe(false);
  expect(
    desk.updateHold("northgate", {
      ...PLACED,
      status: "approved",
      group: "B-",
      units: 3,
      lines: lines.map((l) => ({ ...l, status: "approved" })),
    }).ok,
  ).toBe(true);
  expect(chat.brief().answers.status).toContain("Request fulfilled");
});
