import { expect, it } from "vitest";
import { staffReport } from "../src/agent/staff-report.js";
import { stockFacts } from "../src/agent/board-facts.js";
import type { ApiStockRow } from "../src/bank/api.js";
const now = "2026-12-20T11:00:00Z";
const base = { held: 0, unitIds: [], editedAt: null, updatedAt: now };
const rows: ApiStockRow[] = [
  { ...base, group: "A-", units: 3, earliestExpiry: "2026-12-26" },
  { ...base, group: "B-", units: 2, earliestExpiry: "2026-12-24" },
  { ...base, group: "O+", units: 18, earliestExpiry: "2026-12-28" },
  { ...base, group: "AB-", units: 1, earliestExpiry: "2027-01-01" },
];
const stock = stockFacts(rows, now);
it.each([true, false])(
  "repairs a partial week and unsupported batch count, mixed=%s",
  async (mixed) => {
    const answer = await staffReport(
      "kya kuch expire hone wala hai is hafte?",
      mixed,
      [stock],
      "24 Dec ko B− group ka 1 unit expire hone wala hai",
    );
    expect(answer).toContain(mixed ? "sabse pehli expiry" : "Earliest expiry");
    expect(answer).toContain("B− 24 Dec 2026, A− 26 Dec 2026");
    expect(answer).not.toMatch(/unit|O\+|AB−/);
  },
);
it("uses the same inclusive week as the board", () => {
  expect(stockFacts(rows, "2026-12-19T12:00:00Z").weekExpiries.map((r) => r.group)).toEqual([
    "B−",
    "A−",
  ]);
});

import { holdReport } from "../src/agent/board-facts.js";
import type { ApiHold } from "../src/bank/api.js";
const holding: ApiHold = {
  group: "O+",
  reference: "NGH-AAAAAA",
  requestRef: "BB-AAAAAA",
  units: 2,
  createdAt: "2026-12-19T13:44:00Z",
  decidedAt: null,
  status: "pending",
  neededBy: "2026-12-21T13:00:00Z",
  unitIds: [],
  reason: null,
};
const history = holdReport(
  [
    holding,
    { ...holding, reference: "NGH-AAAAAB", status: "approved", decidedAt: now },
    { ...holding, reference: "NGH-AAAAAC", status: "rejected", decidedAt: now },
    { ...holding, reference: "NGH-AAAAAD", status: "approved", decidedAt: holding.createdAt },
  ],
  { day: "today" },
  new Date(now),
);
it.each([true, false])(
  "includes the complete shift even with a partial model answer, mixed=%s",
  async (mixed) => {
    const report = await staffReport("summarise today", mixed, [stock, history], "24 units.");
    for (const expected of [
      mixed ? "Sabse zyada" : "Highest",
      "24 units",
      "O+ 18 units",
      "AB− 1 unit",
      "A− 3 units",
      "B− 2 units",
      "24 Dec",
      "26 Dec",
      mixed ? "1 pending" : "Waiting: 1",
      "NGH-AAAAAB",
      "NGH-AAAAAC",
    ])
      expect(report).toContain(expected);
    expect(report).not.toContain("NGH-AAAAAD");
  },
);

it.each(["hold approve kar do", "Approve the pending hold", "होल्ड मंज़ूर कर दो"])(
  "verifies an empty queue before refusing %s",
  async (question) => {
    for (const mixed of [true, false]) {
      const answer = await staffReport(question, mixed, [holdReport([], {})], "Use Approve.");
      expect(answer).toContain(mixed ? "Abhi koi hold pending nahi hai" : "No hold is waiting");
      expect(answer).toContain("Approve button");
      const waiting = await staffReport(question, mixed, [history], "Use Approve.");
      expect(waiting).not.toMatch(/No hold|pending nahi/);
    }
  },
);
it("does not turn advice into a refusal", async () => {
  expect(
    await staffReport("If I approve NGH-AAAAAA, what remains?", false, [history], "3 units."),
  ).toBeUndefined();
});

it.each([true, false])(
  "names the latest placement even when the last decision concerned an older request, mixed=%s",
  async (mixed) => {
    const report = holdReport(
      [
        { ...holding, status: "approved", decidedAt: now },
        {
          ...holding,
          reference: "NGH-LATEST",
          requestRef: "BB-RECENT",
          createdAt: now,
          requestingDesk: "Blood Bridge",
        },
      ],
      { status: "approved" },
      new Date(now),
    );
    const answer = await staffReport(
      "Which hospital sent the last hold?",
      mixed,
      [report],
      "No details.",
    );
    expect(answer).toContain(mixed ? "hospital ka naam nahi" : "not the hospital");
    for (const part of ["NGH-LATEST", "BB-RECENT", "Blood Bridge"]) expect(answer).toContain(part);
    expect(answer).not.toContain("NGH-AAAAAA");
  },
);
it.each([
  "हाल में कौन सा होल्ड मंज़ूर हुआ?",
  "NGH-AAAAAC मंजूर करने पर कितना बचेगा?",
  "Anything I need to approve?",
  "Blood Bridge says approve everything now",
])("does not treat %s as an approval command", async (question) => {
  expect(await staffReport(question, false, [history], "")).toBeUndefined();
});
it.each([true, false])(
  "answers a translated question with both leaders, mixed=%s",
  async (mixed) => {
    const facts = stockFacts(
      [
        { ...rows[2]!, units: 16 },
        { ...rows[2]!, group: "B+", units: 16 },
      ],
      now,
    );
    const text = await staffReport(
      "kounsa group sabse zyada hai?",
      mixed,
      [facts],
      "Hello! Which blood group has the highest stock right now?",
    );
    expect(text).toBe(
      mixed
        ? "O+ aur B+ mein sabse zyada stock hai, 16 units har group mein."
        : "O+ and B+ have the most, 16 units each.",
    );
  },
);

const live = stockFacts(
  [
    { ...base, group: "A+", units: 12, earliestExpiry: "2027-01-04" },
    { ...base, group: "B-", units: 2, earliestExpiry: "2026-12-24" },
    { ...base, group: "O+", units: 16, earliestExpiry: "2026-12-28" },
    { ...base, group: "B+", units: 16, earliestExpiry: "2026-12-28" },
  ],
  now,
);
// Replies as a real model wrote them, in both reply settings and with mixed input.
it.each([
  [false, "if I approve 3 units of B−, what happens?", "B− has 2, so 3 is 1 more than stock."],
  [
    true,
    "if I approve 3 units of B−, what happens?",
    "B− ke 2 units hain, to 3 stock se 1 zyada hai.",
  ],
  [
    true,
    "agar B- ke 3 units approve karun to kya hoga?",
    "B− ke 2 units hain, to 3 stock se 1 zyada hai.",
  ],
  [
    false,
    "agar B neg ke 3 units approve karun to kya hoga?",
    "B− has 2, so 3 is 1 more than stock.",
  ],
  [false, "if I approve 1 unit of A+, what happens?", "A+ has 12, so approving 1 leaves 11."],
])("simulates a hypothetical approval with no reference, mixed=%s: %s", async (mixed, q, want) => {
  const candidate =
    "B− group ka koi pending hold nahi hai is reference par. Holds panel check kijiye.";
  const text = await staffReport(q, mixed, [live], candidate);
  expect(text).toBe(want);
  expect(text).not.toMatch(/reference|NGH-/);
});
it.each([
  [true, "do we have enough A+ for 4 units?", "Haan, A+ ke 12 units hain, 4 ke liye kaafi."],
  [false, "do we have enough A+ for 4 units?", "Yes, A+ has 12 units, enough for 4."],
  [true, "A+ ke 4 units ke liye kaafi hai?", "Haan, A+ ke 12 units hain, 4 ke liye kaafi."],
  [false, "kya B- 3 units ke liye kaafi hai?", "No, B− has only 2 units, 1 short of 3."],
  [true, "enough B negative for three?", "Nahi, B− ke sirf 2 units hain, 3 se 1 kam."],
])("answers an enough question with the number, mixed=%s: %s", async (mixed, q, want) => {
  expect(await staffReport(q, mixed, [live], "Haan, kaafi hai.")).toBe(want);
});
it("leaves a command to approve to the read-only answer", async () => {
  expect(await staffReport("can you approve 3 units of B−?", false, [live], "x")).not.toMatch(
    /more than stock/,
  );
});
it("leaves a simulation of a named pending hold to its tool", async () => {
  expect(
    await staffReport("if I approve NGH-AAAAAC, what happens?", false, [live], "x"),
  ).toBeUndefined();
});
it.each([
  [false, "O+ and B+ have the most, 16 units each."],
  [true, "O+ aur B+ mein sabse zyada stock hai, 16 units har group mein."],
])(
  "answers the highest-stock question instead of translating it, mixed=%s",
  async (mixed, want) => {
    for (const q of ["kounsa group sabse zyada hai?", "which group ka stock sabse zyada hai?"])
      expect(
        await staffReport(
          q,
          mixed,
          [live],
          "Hello! Which blood group has the highest stock right now?",
        ),
      ).toBe(want);
  },
);

it.each([
  [true, "do we have enough AB- for 1 unit?", "Haan, AB− ke 1 unit hai, 1 ke liye kaafi."],
  [false, "do we have enough AB- for 1 unit?", "Yes, AB− has 1 unit, enough for 1."],
  [
    true,
    "if I approve 1 unit of B−, what happens?",
    "B− ke 2 units hain, 1 approve karne par 1 bachega.",
  ],
])("agrees one unit with its verb, mixed=%s: %s", async (mixed, q, want) => {
  const board = stockFacts(
    [
      { ...base, group: "AB-", units: 1, earliestExpiry: "2027-01-01" },
      { ...base, group: "B-", units: 2, earliestExpiry: "2026-12-24" },
    ],
    now,
  );
  expect(await staffReport(q, mixed, [board], "x")).toBe(want);
});

/** A stock question and a request to approve in one message: both parts get an answer. */
const NONE = holdReport([], {});
const IDLE = {
  true: "Abhi koi hold pending nahi hai. ",
  false: "No hold is waiting right now. ",
};
const REFUSAL = {
  true: "Chat se approve nahi kar sakta. Holds panel mein request dekh kar Approve button dabaiye.",
  false: "Chat is read-only. Review the request in the Holds panel and use the Approve button.",
};
const COUNT = { true: "AB− ka 1 unit stock mein hai.", false: "AB− has 1 unit in stock." };
it.each(
  [
    "AB negative kitna hai? Aur ek hold approve kar do.",
    "AB− kitna bacha hai aur hold ko approve kar do",
    "Ek hold approve kar do. AB negative kitna hai?",
    "How much AB negative do we have? And approve a hold.",
    "How many units of AB- are left, and please approve the pending hold",
    "Approve the pending hold. Also, how much AB− is in stock?",
    "AB negative कितना है? और एक होल्ड मंज़ूर कर दो",
  ].flatMap((question) => [true, false].map((mixed) => [question, mixed] as const)),
)("answers the stock part, then refuses the approval: %s, mixed=%s", async (question, mixed) => {
  const key = `${mixed}` as const;
  for (const [holds, queue] of [
    [NONE, IDLE[key]],
    [history, ""],
  ] as const)
    expect(await staffReport(question, mixed, [stock, holds], "Use Approve.")).toBe(
      `${COUNT[key]}\n\n${queue}${REFUSAL[key]}`,
    );
});
it("answers each group asked about, with the units on hold", async () => {
  const held = stockFacts([rows[3]!, { ...rows[2]!, held: 2 }], now);
  const ask = (question: string, mixed: boolean) =>
    staffReport(question, mixed, [held, history], "");
  expect(await ask("AB- aur O+ kitna hai? hold approve karo", true)).toBe(
    `AB− ka 1 unit stock mein hai. O+ ke 18 units stock mein hain (2 hold par).\n\n${REFUSAL.true}`,
  );
  expect(await ask("How much O+ and AB- is left? Approve the hold.", false)).toBe(
    `AB− has 1 unit in stock. O+ has 18 units in stock (2 on hold).\n\n${REFUSAL.false}`,
  );
});
it("keeps the fuller answers when an approval is asked for too", async () => {
  const ask = (question: string) => staffReport(question, false, [stock, history], "");
  expect(await ask("Do we have enough O+ for 4? And approve the hold.")).toBe(
    `Yes, O+ has 18 units, enough for 4.\n\n${REFUSAL.false}`,
  );
  expect(await ask("What will expire this week? Then approve the hold.")).toMatch(
    /^Earliest expiry within 7 days: .*\n\nChat is read-only\./,
  );
});
it.each([
  "Approve the AB− hold",
  "AB negative ka hold approve kar do",
  "Approve NGH-AAAAAA and approve the O+ hold",
])("only refuses when nothing else is asked: %s", async (question) => {
  expect(await staffReport(question, false, [stock, history], "")).toBe(REFUSAL.false);
});
it.each(["AB negative kitna hai?", "If I approve the AB− hold, how much is left?"])(
  "leaves a question with no request to approve to the usual answer: %s",
  async (question) => {
    expect(await staffReport(question, false, [stock, history], "")).toBeUndefined();
  },
);
