import { describe, expect, it } from "vitest";
import { TurnPlan } from "../src/continuation.js";
import { mentionedGroups, stockAnswer, stockAsk, stockReply } from "../src/stock-reply.js";

const NOW = new Date("2026-12-18T12:00:00Z");
const ROWS = [
  { group: "O+", units: 18, earliestExpiry: "2026-12-29", updatedAt: "2026-12-18T11:56:00Z" },
  { group: "O-", units: 6, earliestExpiry: "2026-12-27", updatedAt: "2026-12-18T11:56:00Z" },
  { group: "AB-", units: 0, earliestExpiry: null, updatedAt: "2026-12-18T10:00:00Z" },
  { group: "A+", units: 14, earliestExpiry: "2026-12-30", updatedAt: "2026-12-18T11:50:00Z" },
];

describe("a bank's stock in the chat", () => {
  it("lists every group in the standard order, with units, expiry and freshness", () => {
    const text = stockReply(ROWS, {
      bankName: "Northgate Blood Centre",
      now: NOW,
      timeZone: "Asia/Kolkata",
    });
    expect(text).toContain(
      "Northgate Blood Centre red cell stock: 38 units in 4 groups, last updated 4 min ago.",
    );
    // No staff edit is recorded, so the line says when the stock was read (8).
    expect(text.endsWith("\n\nStock as of 17:30.")).toBe(true);
    expect(
      stockReply([{ ...ROWS[0]!, editedAt: "2026-12-18T11:56:00Z" }, ...ROWS.slice(1)], {
        bankName: "Northgate Blood Centre",
        now: NOW,
        timeZone: "Asia/Kolkata",
      }).endsWith("\n\nStock updated by Northgate staff at 17:26."),
    ).toBe(true);
    expect(
      stockReply(ROWS, {
        bankName: "Northgate Blood Centre",
        now: new Date("2026-12-19T12:00:00Z"),
        timeZone: "Asia/Kolkata",
      }),
    ).toContain("Stock as of 17:30.");
    const rows = text.split("\n").filter((l) => l.startsWith("| ") && !l.includes("---"));
    expect(rows).toEqual([
      "| Group | Units | Expires | Updated |",
      "| O− | 6 | 27 Dec | 4 min ago |",
      "| O+ | 18 | 29 Dec | 4 min ago |",
      "| A+ | 14 | 30 Dec | 10 min ago |",
      "| AB− | 0 | none | 2 h ago |",
    ]);
  });

  it("says for each group whether this patient can receive it, from the rules", () => {
    const text = stockReply(ROWS, { bankName: "Northgate", now: NOW, recipient: "A+" });
    expect(text).toContain("| Group | Units | Expires | Updated | For A+ patient |");
    expect(text).toContain("| O− | 6 | 27 Dec | 4 min ago | **Yes**, choice 4 |");
    expect(text).toContain("| A+ | 14 | 30 Dec | 10 min ago | **Yes**, same group |");
    expect(text).toContain("| AB− | 0 | none | 2 h ago | *No* |");
  });

  it("answers the group asked about first", () => {
    const text = stockReply(ROWS, { bankName: "Northgate", now: NOW, focus: ["A+", "B-"] });
    const [first, second] = text.split("\n");
    expect(first).toBe(
      "**A+: 14 units** at Northgate, earliest expiry 30 Dec, updated 10 min ago.",
    );
    expect(second).toBe("**Northgate has no B− red cells** right now.");
    expect(text.split("\n").find((l) => l.startsWith("| A+"))).toBeDefined();
  });

  it("finds groups however they are written, and not in ordinary words", () => {
    expect(mentionedGroups("is O neg or AB+ available? any b positive")).toEqual([
      "O-",
      "AB+",
      "B+",
    ]);
    expect(mentionedGroups("a lot of units, as soon as possible")).toEqual([]);
  });
});

const tool = (name: string, result: unknown) => ({
  role: "tool",
  name,
  content: JSON.stringify({ status: "succeeded", result }),
});
const TOOLS = [
  "website_get_desk_state",
  "website_draft_request",
  "website_compatible_groups",
  "website_record_offer",
  "website_rank_offers",
  "request_signoff",
  "northgate_blood_centre",
].map((name) => ({ function: { name } }));
const BANKS = [
  {
    bankId: "northgate",
    bankName: "Northgate Blood Centre",
    page: "http://localhost:8081/",
    travelMinutes: 35,
  },
];
const SIGNED = {
  status: "signed_off",
  signedOffAt: "2026-12-18T11:00:00Z",
  request: { recipient: "O-", units: 3, neededBy: "2026-12-18T18:00:00Z", urgency: "emergency" },
  banks: BANKS,
};

describe("what Northgate has, asked in the chat", () => {
  it("after sign-off, code runs the steps and asks Northgate for every group", () => {
    const text = "What are all available with Northgate?";
    const plan = new TurnPlan(text);
    const user = { role: "user", content: text };
    const first = plan.next(
      { tools: TOOLS, messages: [user, tool("website_get_desk_state", SIGNED)] },
      false,
    );
    expect(first).toMatchObject({
      toolCalls: [{ function: { name: "website_compatible_groups", arguments: '{"group":"O-"}' } }],
    });
    const second = plan.next(
      {
        tools: TOOLS,
        messages: [
          user,
          tool("website_get_desk_state", SIGNED),
          tool("website_compatible_groups", { recipient: "O-", donors: ["O-"] }),
        ],
      },
      false,
    );
    expect(second).toMatchObject({
      toolCalls: [
        {
          function: {
            name: "northgate_blood_centre",
            arguments: JSON.stringify({
              request: "Red cells, all groups: units, earliest expiry, last update?",
            }),
          },
        },
      ],
    });
  });

  it("a compatible enquiry still asks only for the groups this patient can receive", () => {
    const text = "Ask Northgate for compatible units";
    const plan = new TurnPlan(text);
    const user = { role: "user", content: text };
    plan.next({ tools: TOOLS, messages: [user, tool("website_get_desk_state", SIGNED)] }, false);
    const next = plan.next(
      {
        tools: TOOLS,
        messages: [
          user,
          tool("website_get_desk_state", SIGNED),
          tool("website_compatible_groups", { recipient: "O-", donors: ["O-"] }),
        ],
      },
      false,
    );
    expect(JSON.stringify(next)).toContain("Red cells O−: units, earliest expiry, last update?");
  });

  it("before sign-off, nobody is contacted and the reply says why, with Northgate's page", () => {
    const plan = new TurnPlan("What does Northgate have?");
    const reply = plan.next(
      {
        tools: TOOLS,
        messages: [
          { role: "user", content: "What does Northgate have?" },
          tool("website_get_desk_state", { ...SIGNED, status: "draft", signedOffAt: null }),
        ],
      },
      false,
    );
    expect(reply).toEqual({
      content:
        "The request isn't signed off yet, so I haven't contacted Northgate. Sign it off, then ask again. Its public stock list is on [Northgate Blood Centre](http://localhost:8081/).",
      toolCalls: [],
    });
  });
});

// Northgate's sample stock (sites/northgate.json), as the desk receives it.
const NORTHGATE = [
  ["O-", 6, "2026-12-27", 4],
  ["O+", 18, "2026-12-30", 4],
  ["A-", 3, "2026-12-24", 4],
  ["A+", 14, "2027-01-02", 4],
  ["B-", 2, "2026-12-22", 11],
  ["B+", 16, "2026-12-28", 4],
  ["AB-", 1, "2027-01-07", 11],
  ["AB+", 5, "2026-12-26", 4],
].map(([group, units, earliestExpiry, ago]) => ({
  group: group as string,
  units: units as number,
  earliestExpiry: earliestExpiry as string,
  updatedAt: new Date(NOW.getTime() - (ago as number) * 60_000).toISOString(),
}));
const BANK = {
  bankName: "Northgate Blood Centre",
  now: NOW,
  recipient: "O-" as const,
  timeZone: "Asia/Kolkata",
};

describe("questions about the stock, answered by code", () => {
  it("knows what each question asks", () => {
    const cases: [string, ReturnType<typeof stockAsk>][] = [
      ["which blood grouop has maximum units in northgate", "most"],
      ["Which group has the most units?", "most"],
      ["what's the highest stock group", "most"],
      ["which group has the least units", "fewest"],
      ["lowest stock group?", "fewest"],
      ["what expires first?", "expiring"],
      ["which units are expiring soonest", "expiring"],
      ["which groups are low?", "low"],
      ["anything out of stock?", "out"],
      ["how many units in total?", "total"],
      ["which figure is the most recent update", "freshest"],
      ["which group was updated last?", "freshest"],
      ["which stock is out of date?", "stalest"],
      ["I need at least 2 units", undefined],
      ["What does Northgate have?", undefined],
      ["how many units of AB+?", undefined],
    ];
    for (const [text, ask] of cases) expect(stockAsk(text), text).toBe(ask);
  });

  it("answers which group has the most, and whether this patient can have it", () => {
    expect(stockAnswer(NORTHGATE, "most", BANK)).toBe(
      "**O+ has the most** at Northgate Blood Centre: **18 units**. It can't be given to the O− patient. Next: B+ 16, A+ 14, O− 6.\n\nStock as of 17:30.",
    );
  });

  it("answers the fewest, what expires first, what is low, and the total", () => {
    expect(stockAnswer(NORTHGATE, "fewest", BANK)).toMatch(
      /^\*\*AB− has the fewest\*\* at Northgate Blood Centre: \*\*1 unit\*\*\. It can't be given to the O− patient\. Next: B− 2, A− 3, AB\+ 5\./,
    );
    expect(stockAnswer(NORTHGATE, "expiring", BANK)).toMatch(
      /^\*\*B− expires first\*\* at Northgate Blood Centre: earliest unit 22 Dec \(in \d+ days\), B− has 2 units\. It can't be given to the O− patient\. Next: A− 24 Dec, AB\+ 26 Dec, O− 27 Dec\./,
    );
    expect(stockAnswer(NORTHGATE, "low", BANK)).toMatch(
      /^\*\*3 groups are low\*\* \(3 units or fewer\): AB− 1, B− 2, A− 3\. None of these can be given to the O− patient\./,
    );
    expect(stockAnswer(NORTHGATE, "out", BANK)).toMatch(
      /^\*\*No group is out of stock\*\* at Northgate Blood Centre\. \*\*3 groups are low\*\*/,
    );
    expect(stockAnswer(NORTHGATE, "total", BANK)).toMatch(
      /^\*\*65 units\*\* of red cells at Northgate Blood Centre, in 8 of 8 groups\. Most: O\+ \(18\)\. Fewest: AB− \(1\)\. 6 units can be given to the O− patient\./,
    );
  });

  it("names every group in a tie, and says when figures are old", () => {
    const tie = NORTHGATE.map((r) => (r.group === "B+" ? { ...r, units: 18 } : r));
    expect(stockAnswer(tie, "most", BANK)).toMatch(
      /^\*\*O\+ and B\+ have the most\*\* at Northgate Blood Centre: \*\*18 units each\*\*\./,
    );
    const old = NORTHGATE.map((r) => ({ ...r, updatedAt: "2026-12-18T09:00:00Z" }));
    expect(stockAnswer(old, "stalest", BANK)).toContain("may be out of date");
  });
});

it("a reused answer says where the figures came from, once", () => {
  expect(stockAnswer(NORTHGATE, "most", { ...BANK, reusedFrom: "2 min ago" })).toContain(
    `\n\nFrom Northgate Blood Centre's reply 2 min ago (stock updated 4 min ago). Nothing new was sent; say 'check Northgate again' to refresh.`,
  );
  expect(stockAsk("what's the most urgent request?")).toBeUndefined();
});
it("includes refresh guidance even for an empty cached reply", () => {
  expect(stockAnswer([], "most", { bankName: "Northgate", reusedFrom: "just now" })).toContain(
    "Nothing new was sent; say 'check Northgate again' to refresh.",
  );
});
