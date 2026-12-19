import { describe, expect, it } from "vitest";
import { rankOffers, type BloodGroup, type Offer, type RankRequest } from "../src/index.js";

const NOW = new Date("2026-12-18T08:00:00Z");
const NEEDED_BY = "2026-12-18T09:00:00Z";

function offer(bankId: string, group: BloodGroup, extra: Partial<Offer> = {}): Offer {
  return {
    bankId,
    bankName: bankId.charAt(0).toUpperCase() + bankId.slice(1),
    group,
    unitsAvailable: 5,
    earliestExpiry: "2026-12-25",
    travelMinutes: 30,
    updatedAt: "2026-12-18T07:56:00Z",
    ...extra,
  };
}

function request(recipient: BloodGroup, units = 2): RankRequest {
  return { recipient, units, neededBy: NEEDED_BY };
}

const order = (offers: Offer[], req: RankRequest) =>
  rankOffers(req, offers, NOW).ranked.map((r) => `${r.offer.bankId}:${r.offer.group}`);

describe("section 10.3 ranking rules", () => {
  it("rule 1: an exact match ranks before any substitute, even a nearer one", () => {
    const result = rankOffers(
      request("O+"),
      [offer("near", "O-", { travelMinutes: 5 }), offer("far", "O+", { travelMinutes: 90 })],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.bankId)).toEqual(["far", "near"]);
    expect(result.ranked[0]).toMatchObject({
      exactMatch: true,
      preference: 0,
      aboveNext: { rule: 1 },
    });
  });

  it("rule 1 keeps O− for patients who cannot take their own group", () => {
    const ranked = order(
      [
        offer("a", "O-", { unitsAvailable: 20, travelMinutes: 5 }),
        offer("b", "O+", { travelMinutes: 60 }),
      ],
      request("O+"),
    );
    expect(ranked[0]).toBe("b:O+");
  });

  it("rule 2: substitutes follow the table order (A+ patient: A-, O+, O-)", () => {
    const offers = [
      offer("x", "O-", { travelMinutes: 1 }),
      offer("y", "O+", { travelMinutes: 2 }),
      offer("z", "A-", { travelMinutes: 3 }),
    ];
    const result = rankOffers(request("A+"), offers, NOW);
    expect(result.ranked.map((r) => r.offer.group)).toEqual(["A-", "O+", "O-"]);
    expect(result.ranked.map((r) => r.aboveNext?.rule ?? null)).toEqual([2, 2, null]);
    expect(result.ranked[0]!.aboveNext!.text).toBe(
      "A− comes before O+ in the substitute order for an A+ patient.",
    );
  });

  it("rule 2: an AB+ patient with every group on offer gets the full table order", () => {
    const groups: BloodGroup[] = ["O-", "B-", "AB-", "O+", "A+", "B+", "A-", "AB+"];
    const ranked = rankOffers(
      request("AB+"),
      groups.map((g, i) => offer(`b${i}`, g)),
      NOW,
    ).ranked.map((r) => r.offer.group);
    expect(ranked).toEqual(["AB+", "AB-", "A+", "A-", "B+", "B-", "O+", "O-"]);
  });

  it("rule 3: a bank that can supply all units ranks before a partial one, even if further", () => {
    const result = rankOffers(
      request("B+", 4),
      [
        offer("partial", "B+", { unitsAvailable: 3, travelMinutes: 10 }),
        offer("full", "B+", { unitsAvailable: 4, travelMinutes: 50 }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => [r.offer.bankId, r.coversAll])).toEqual([
      ["full", true],
      ["partial", false],
    ]);
    expect(result.ranked[0]!.aboveNext).toMatchObject({ rule: 3 });
    expect(result.ranked[1]!.reasons).toContain("Can supply 3 of 4 units.");
  });

  it("rule 4: within the same match level, fresh stock ranks above stale stock, before travel time", () => {
    const result = rankOffers(
      request("O+"),
      [
        offer("near", "O+", { travelMinutes: 10, updatedAt: "2026-12-18T06:25:00Z" }),
        offer("far", "O+", { travelMinutes: 50, updatedAt: "2026-12-18T07:58:00Z" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => [r.offer.bankId, r.stale])).toEqual([
      ["far", false],
      ["near", true],
    ]);
    expect(result.ranked[0]!.aboveNext).toEqual({
      rule: 4,
      text: "Stock is up to date; Near last updated 95 min ago, so its stock may be out of date.",
    });
  });

  it("rule 4 never beats rule 1: a stale exact match still ranks above a fresh substitute", () => {
    const ranked = order(
      [
        offer("fresh", "O-", { travelMinutes: 5, updatedAt: "2026-12-18T07:59:00Z" }),
        offer("stale", "O+", { travelMinutes: 60, updatedAt: "2026-12-18T05:00:00Z" }),
      ],
      request("O+"),
    );
    expect(ranked).toEqual(["stale:O+", "fresh:O-"]);
  });

  it("rule 4 never beats rule 2: a stale earlier substitute ranks above a fresh later one", () => {
    const result = rankOffers(
      request("A+"),
      [
        offer("fresh", "O+", { updatedAt: "2026-12-18T07:59:00Z" }),
        offer("stale", "A-", { updatedAt: "2026-12-18T05:00:00Z" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.group)).toEqual(["A-", "O+"]);
    expect(result.ranked[0]!.aboveNext).toMatchObject({ rule: 2 });
  });

  it("rule 4 never beats rule 3: a stale bank that can supply every unit ranks above a fresh partial one", () => {
    const result = rankOffers(
      request("B+", 4),
      [
        offer("fresh-partial", "B+", { unitsAvailable: 2, updatedAt: "2026-12-18T07:59:00Z" }),
        offer("stale-full", "B+", { unitsAvailable: 6, updatedAt: "2026-12-18T05:00:00Z" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.bankId)).toEqual(["stale-full", "fresh-partial"]);
    expect(result.ranked[0]!.aboveNext).toMatchObject({ rule: 3 });
  });

  it("rule 4 starts after 60 minutes: 60 min old is fresh, 61 min old is stale", () => {
    const result = rankOffers(
      request("AB+"),
      [
        offer("sixty-one", "AB+", { travelMinutes: 5, updatedAt: "2026-12-18T06:59:00Z" }),
        offer("sixty", "AB+", { travelMinutes: 40, updatedAt: "2026-12-18T07:00:00Z" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => [r.offer.bankId, r.stale])).toEqual([
      ["sixty", false],
      ["sixty-one", true],
    ]);
  });

  it("two stale offers are still ordered by travel time", () => {
    const ranked = order(
      [
        offer("far", "A-", { travelMinutes: 45, updatedAt: "2026-12-18T05:00:00Z" }),
        offer("near", "A-", { travelMinutes: 12, updatedAt: "2026-12-18T05:00:00Z" }),
      ],
      request("A-"),
    );
    expect(ranked).toEqual(["near:A-", "far:A-"]);
  });

  it("rule 5: shorter travel time first", () => {
    const result = rankOffers(
      request("A-"),
      [offer("far", "A-", { travelMinutes: 45 }), offer("near", "A-", { travelMinutes: 12 })],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.bankId)).toEqual(["near", "far"]);
    expect(result.ranked[0]!.aboveNext).toEqual({
      rule: 5,
      text: "Shorter travel time: 12 min against 45 min.",
    });
  });

  it("rule 6: units that expire sooner first, while still valid when needed", () => {
    const result = rankOffers(
      request("O-"),
      [
        offer("later", "O-", { earliestExpiry: "2026-12-30" }),
        offer("sooner", "O-", { earliestExpiry: "2026-12-19" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.bankId)).toEqual(["sooner", "later"]);
    expect(result.ranked[0]!.aboveNext).toMatchObject({ rule: 6 });
  });

  it("rule 6: units that expire before (or exactly at) the needed-by time are excluded", () => {
    const result = rankOffers(
      request("O-"),
      [
        offer("before", "O-", { earliestExpiry: "2026-12-18T08:30:00Z" }),
        offer("at", "O-", { earliestExpiry: NEEDED_BY }),
        offer("after", "O-", { earliestExpiry: "2026-12-18T09:01:00Z" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.bankId)).toEqual(["after"]);
    expect(result.excluded.map((e) => [e.offer.bankId, e.code])).toEqual([
      ["before", "expires_before_needed"],
      ["at", "expires_before_needed"],
    ]);
  });

  it("rule 7: more recently updated stock first", () => {
    const result = rankOffers(
      request("AB-"),
      [
        offer("old", "AB-", { updatedAt: "2026-12-18T07:00:00Z" }),
        offer("fresh", "AB-", { updatedAt: "2026-12-18T07:55:00Z" }),
      ],
      NOW,
    );
    expect(result.ranked.map((r) => [r.offer.bankId, r.minutesSinceUpdate])).toEqual([
      ["fresh", 5],
      ["old", 60],
    ]);
    expect(result.ranked[0]!.aboveNext).toMatchObject({ rule: 7 });
  });

  it("rules apply in order: rule 1 outranks rules 3 to 7 together", () => {
    const exactButWorse = offer("exact", "B-", {
      unitsAvailable: 1,
      travelMinutes: 99,
      earliestExpiry: "2027-01-30",
      updatedAt: "2026-12-18T05:00:00Z",
    });
    const substituteButBetter = offer("sub", "O-", {
      unitsAvailable: 9,
      travelMinutes: 1,
      earliestExpiry: "2026-12-19",
      updatedAt: "2026-12-18T07:59:00Z",
    });
    expect(order([substituteButBetter, exactButWorse], request("B-", 2))).toEqual([
      "exact:B-",
      "sub:O-",
    ]);
  });

  it("stock over 60 minutes old is flagged as possibly out of date", () => {
    const [ranked] = rankOffers(
      request("O+"),
      [offer("a", "O+", { updatedAt: "2026-12-18T06:30:00Z" })],
      NOW,
    ).ranked;
    expect(ranked).toMatchObject({ stale: true, minutesSinceUpdate: 90 });
    expect(ranked!.reasons).toContain("Stock may be out of date.");
  });

  it("equal offers are ordered by bank name, and the order does not depend on input order", () => {
    const offers = [offer("riverside", "A+"), offer("northgate", "A+"), offer("hillview", "A+")];
    const expected = ["hillview:A+", "northgate:A+", "riverside:A+"];
    expect(order(offers, request("A+"))).toEqual(expected);
    expect(order([...offers].reverse(), request("A+"))).toEqual(expected);
    expect(rankOffers(request("A+"), offers, NOW).ranked[0]!.aboveNext).toMatchObject({ rule: 8 });
  });

  it("the last offer has no 'above next' reason, and ranks are 1-based", () => {
    const { ranked } = rankOffers(
      request("O-"),
      [offer("a", "O-"), offer("b", "O-", { travelMinutes: 40 })],
      NOW,
    );
    expect(ranked.map((r) => r.rank)).toEqual([1, 2]);
    expect(ranked[1]!.aboveNext).toBeNull();
  });
});

describe("offers code refuses (section 12.2)", () => {
  it("a group the patient cannot take is excluded, whatever the bank says", () => {
    const result = rankOffers(
      request("O-"),
      [offer("a", "O+"), offer("b", "A-"), offer("c", "O-")],
      NOW,
    );
    expect(result.ranked.map((r) => r.offer.bankId)).toEqual(["c"]);
    expect(result.excluded.map((e) => [e.offer.bankId, e.code])).toEqual([
      ["a", "incompatible"],
      ["b", "incompatible"],
    ]);
    expect(result.excluded[0]!.reason).toBe("O+ red cells cannot be given to an O− patient.");
  });

  it("a bank with no units of the group is excluded", () => {
    expect(
      rankOffers(request("A+"), [offer("a", "A+", { unitsAvailable: 0 })], NOW).excluded,
    ).toMatchObject([{ code: "no_units" }]);
  });

  it.each([
    ["an unknown group", { group: "C+" as BloodGroup }],
    ["negative units", { unitsAvailable: -2 }],
    ["fractional units", { unitsAvailable: 1.5 }],
    ["a bad expiry", { earliestExpiry: "next week" }],
    ["a bad update time", { updatedAt: "" }],
    ["a negative travel time", { travelMinutes: -5 }],
    ["no bank name", { bankName: "" }],
  ])("malformed data (%s) is rejected", (_label, extra) => {
    const result = rankOffers(request("AB+"), [offer("bad", "AB+", extra)], NOW);
    expect(result.ranked).toEqual([]);
    expect(result.excluded).toMatchObject([{ code: "malformed" }]);
  });

  it("no offers gives an empty ranking", () => {
    expect(rankOffers(request("O+"), [], NOW)).toEqual({ ranked: [], excluded: [] });
  });
});
