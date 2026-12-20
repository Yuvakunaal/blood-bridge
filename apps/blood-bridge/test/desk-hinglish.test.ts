import { expect, it } from "vitest";
import { toHinglish } from "@bb/agent-kit";
import { smalltalkOf } from "../../../packages/agent-kit/src/continuation.js";
import { createConversation } from "../src/desk/conversation.js";
import { createDeskStore } from "../src/desk/store.js";

const START = new Date("2026-12-18T08:00:00Z");
let clock = START;
const NG = {
  bankId: "northgate",
  bankName: "Northgate Blood Centre",
  shortName: "Northgate",
  tool: "northgate_blood_centre",
};
const DRAFT = {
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
const EN =
  /\b(?:the|is|are|was|were|to|of|and|for|not|no|can't|cannot|has|have|this|that|it|be|before|after|only|first|already|been|so|nothing|there|will|your|you|with|yet|any|from|at)\b/gi;
const HI =
  /\b(?:hai|hain|nahi|nahin|kar|kijiye|ke|ka|ki|ko|se|mein|par|tak|ho|gaya|gayi|abhi|pehle|aur|ya|sirf|bhi|liye|chahiye|boliye|dijiye|raha|rahi|hua|hui|jaata|jaati|kya|koi|kuch|yeh|woh|phir|bataiye|poochiye|kijiye|hoga)\b/i;
const out = new Set<string>();
/** Every reply seen, in English and in Hinglish, for the unit-count check. */
const texts: string[] = [];
const add = (where: string, text: unknown) => {
  if (typeof text !== "string" || !text.trim()) return;
  const h = toHinglish(text);
  texts.push(text, h);
  for (const s of h.split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+/))) {
    const t = s.trim();
    if (
      (t.match(EN) ?? []).length >= 1 &&
      t.split(/\s+/).length >= 4 &&
      !HI.test(t) &&
      !where.includes("summary")
    )
      out.add(`${where} | ${t}`);
  }
};
function fresh() {
  let n = 0;
  const desk = createDeskStore({
    now: () => clock,
    timeZone: "Asia/Kolkata",
    holdBanks: [NG],
    random: (b) => {
      n++;
      b.fill(0);
      b[b.length - 1] = n;
      return b;
    },
  });
  const chat = createConversation({ desk, now: () => START, timeZone: "Asia/Kolkata" });
  return { desk, chat };
}
const probe = (
  label: string,
  desk: ReturnType<typeof fresh>["desk"],
  chat: ReturnType<typeof fresh>["chat"],
) => {
  const r = (x: unknown) =>
    (x as { reason?: string; ok?: boolean })?.ok === false
      ? (x as { reason: string }).reason
      : undefined;
  add(label + " prepare reserve", r(desk.prepareHold({ purpose: "reserve" })));
  add(label + " prepare status", r(desk.prepareHold({ purpose: "status" })));
  add(label + " signOff", r(desk.signOff(99)));
  add(label + " rank", r(desk.rankOffers()));
  add(label + " recordOffer", r(desk.recordOffer({ ...OFFER, group: "A+" })));
  add(label + " recordHold", r(desk.recordHold("northgate", { ok: true })));
  add(
    label + " updateHold",
    r(
      desk.updateHold("northgate", {
        ok: true,
        reference: "NGH-ZZZZZZ",
        requestRef: "BB-X",
        status: "approved",
        decidedAt: START.toISOString(),
      }),
    ),
  );
  const b = chat.brief();
  add(label + " summary", b.summary);
  for (const [k, v] of Object.entries(b.answers ?? {})) add(`${label} answers.${k}`, v);
  for (const mode of ["wait", "undo"]) {
    const s = chat.stop(mode);
    add(`${label} stop ${mode}`, s.message);
  }
};
/*
 * Every code-written desk reply in Hinglish, state by state: the store's refusals, the
 * conversation's stop and undo messages and its status, time and ranking answers. A
 * sentence with English words and no Hinglish ones means a missing template in
 * hinglish.ts: the reply would show in English with the switch on Hinglish.
 */
it("leaves no English sentence in any desk state's code-written reply", () => {
  // empty
  let { desk, chat } = fresh();
  probe("empty", desk, chat);
  add("empty draft missing", chat.draft({ group: "O neg" } as never).message);
  for (const q of [
    "hi",
    "what can you help with?",
    "what AI key",
    "thanks",
    "which languages?",
    "who are you",
  ])
    add("smalltalk " + q, smalltalkOf(q));
  // draft
  ({ desk, chat } = fresh());
  chat.heard("2 units O neg by 14:30 today, urgent");
  add("draft saved", chat.draft(DRAFT as never).message);
  chat.heard("make it 3 units");
  add("draft change", chat.draft({ units: 3 } as never).message);
  probe("draft", desk, chat);
  add("draft stop cancel", chat.stop("cancel").message);
  // signed, ranked, holds
  const signed = () => {
    const f = fresh();
    f.desk.draftRequest(DRAFT as never);
    f.desk.signOff(1);
    return f;
  };
  ({ desk, chat } = signed());
  probe("signed", desk, chat);
  ({ desk, chat } = signed());
  desk.recordOffer(OFFER);
  probe("ranked", desk, chat);
  const hold = (status?: string, extra: Record<string, unknown> = {}) => {
    const f = signed();
    f.desk.recordOffer(OFFER);
    f.desk.prepareHold({ purpose: "reserve" });
    const ref = f.desk.getSnapshot().reference;
    f.desk.recordHold("northgate", {
      ok: true,
      reference: "NGH-ECY6VK",
      status: "pending",
      group: "O-",
      units: 2,
      neededBy: "2026-12-18T09:00:00.000Z",
      requestRef: ref,
    });
    if (status)
      f.desk.updateHold("northgate", {
        ok: true,
        reference: "NGH-ECY6VK",
        requestRef: ref,
        status,
        decidedAt: START.toISOString(),
        ...extra,
      });
    return f;
  };
  for (const [s, extra] of [
    [undefined, {}],
    ["approved", {}],
    ["rejected", { reason: "Units reserved for theatre." }],
    ["expired", { reason: "No staff decision in time." }],
  ] as const) {
    ({ desk, chat } = hold(s, extra));
    probe("hold " + (s ?? "pending"), desk, chat);
    add(`hold ${s ?? "pending"} stop cancel`, chat.stop("cancel").message);
    add(`hold ${s ?? "pending"} stop start_over`, hold(s, extra).chat.stop("start_over").message);
  }
  add("signed stop cancel", signed().chat.stop("cancel").message);
  add("signed stop start_over", signed().chat.stop("start_over").message);
  // Time passed, after sign-off and with an offer.
  ({ desk, chat } = signed());
  desk.recordOffer(OFFER);
  clock = new Date("2026-12-18T10:00:00Z");
  probe("passed", desk, chat);
  clock = START;
  // No offer met the request: an offer of a group the patient can't receive is not recorded, so use a short one.
  ({ desk, chat } = signed());
  desk.recordOffer({ ...OFFER, unitsAvailable: 0 });
  probe("no offer", desk, chat);
  // A request for more units than the bank offered.
  {
    const f = fresh();
    f.desk.draftRequest({ ...DRAFT, units: 8 } as never);
    f.desk.signOff(1);
    f.desk.recordOffer({ ...OFFER, unitsAvailable: 3 });
    probe("short", f.desk, f.chat);
  }
  expect([...out]).toEqual([]);
});

it.each([
  [
    "Only Northgate staff can approve hold NGH-ECY6VK, in Northgate's own Holds panel; this chat can't. Say \"check hold status\" to ask Northgate where it stands.",
    'Hold NGH-ECY6VK sirf Northgate staff approve kar sakte hain, Northgate ke apne Holds panel mein; yeh chat nahi kar sakti. Northgate se haal poochne ke liye "check hold status" boliye.',
  ],
  [
    "Hold NGH-ECY6VK is already approved by Northgate.",
    "Hold NGH-ECY6VK Northgate pehle hi approve kar chuka hai.",
  ],
])("words the chat's approval refusal in Hinglish: %s", (english, hinglish) => {
  expect(toHinglish(english)).toBe(hinglish);
});

it("words the second-reserve refusal in Hinglish, with every fact as code wrote it", () => {
  const { desk } = fresh();
  desk.draftRequest({ ...DRAFT, group: "A+" } as never);
  desk.signOff(1);
  desk.recordOffer({ ...OFFER, group: "A+" });
  desk.prepareHold({ purpose: "reserve" });
  const ref = desk.getSnapshot().reference;
  desk.recordHold("northgate", {
    ok: true,
    reference: "NGH-ECY6VK",
    status: "pending",
    group: "A+",
    units: 2,
    neededBy: "2026-12-18T09:00:00.000Z",
    requestRef: ref,
  });
  desk.updateHold("northgate", {
    ok: true,
    reference: "NGH-ECY6VK",
    requestRef: ref,
    status: "approved",
    decidedAt: START.toISOString(),
  });
  const refused = desk.prepareHold({ purpose: "reserve" }) as { ok: false; reason: string };
  expect(refused.reason).toBe(
    "Hold NGH-ECY6VK at Northgate Blood Centre is already approved: 2 units of A+ are reserved.",
  );
  expect(toHinglish(refused.reason)).toBe(
    "Hold NGH-ECY6VK Northgate Blood Centre par pehle hi approve ho chuka hai: A+ ke 2 units reserve hain.",
  );
});

it("agrees one unit with its verb in every code-written reply, in English and Hinglish", () => {
  texts.length = 0;
  for (const status of [undefined, "approved", "rejected", "expired"]) {
    const { desk, chat } = fresh();
    desk.draftRequest({ ...DRAFT, units: 1 } as never);
    desk.signOff(1);
    desk.recordOffer({ ...OFFER, unitsAvailable: 1 });
    probe("one unit before hold", desk, chat);
    desk.prepareHold({ purpose: "reserve" });
    const ref = desk.getSnapshot().reference;
    desk.recordHold("northgate", {
      ok: true,
      reference: "NGH-ECY6VK",
      status: "pending",
      group: "O-",
      units: 1,
      neededBy: "2026-12-18T09:00:00.000Z",
      requestRef: ref,
    });
    if (status)
      desk.updateHold("northgate", {
        ok: true,
        reference: "NGH-ECY6VK",
        requestRef: ref,
        status,
        decidedAt: START.toISOString(),
        ...(status === "rejected" ? { reason: "Units reserved for theatre." } : {}),
      });
    probe("one unit " + (status ?? "pending"), desk, chat);
    add("one unit stop cancel", chat.stop("cancel").message);
  }
  const wrong = texts.filter(
    (t) => /\b1 units\b/.test(t) || /\b1 unit\b[^.:;\n]*?\b(are|were|hain|bachenge)\b/.test(t),
  );
  expect(texts.length).toBeGreaterThan(20);
  expect(wrong).toEqual([]);
  expect(texts.some((t) => /1 unit of O− (is|are) reserved/.test(t))).toBe(true);
});
