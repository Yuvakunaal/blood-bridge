import fc from "fast-check";
import { describe, expect, it } from "vitest";
import northgate from "../../../sites/northgate.json";
import riverside from "../../../sites/riverside.json";
import hillview from "../../../sites/hillview.json";
import {
  BLOOD_GROUPS,
  holdable,
  isBloodGroup,
  isCompatible,
  rankBanks,
  staleGroups,
  type BloodGroup,
  type Offer,
} from "../src/index.js";

const now = new Date("2026-12-20T08:00:59Z");
const at = (minutes: number) =>
  new Date(Date.parse("2026-12-20T08:00:00Z") + minutes * 60000).toISOString();
const seed = [northgate, riverside, hillview].flatMap((bank) =>
  bank.seed.stock.map((r): Offer => {
    if (!isBloodGroup(r.group)) throw Error("Invalid sample group");
    return {
      bankId: bank.id,
      bankName: bank.name,
      group: r.group,
      unitsAvailable: r.units,
      travelMinutes: bank.travelMinutes,
      earliestExpiry: at(r.expiresInDays * 1440).slice(0, 10),
      updatedAt: at(-r.updatedMinutesAgo),
    };
  }),
);
function offer(id: string, group: BloodGroup, units: number, minutes = 20, days = 5): Offer {
  return {
    bankId: id,
    bankName: id,
    group,
    unitsAvailable: units,
    travelMinutes: minutes,
    earliestExpiry: at(days * 1440),
    updatedAt: at(-5),
  };
}
function rank(recipient: BloodGroup, units: number, offers = seed, minutes = 120) {
  return rankBanks({ recipient, units, neededBy: at(minutes) }, offers, now);
}
describe("bank ranking against the site seeds", () => {
  it.each([
    ["O-", "riverside"],
    ["A+", "northgate"],
    ["B-", "hillview"],
    ["AB-", "hillview"],
  ] as const)("chooses the bank with all four %s units", (group, id) => {
    const result = rank(group, 4);
    expect(result.recommendation).toMatchObject({
      kind: "single",
      legs: [{ bankId: id, exactUnits: 4, lines: [{ group, units: 4 }] }],
    });
    expect(result.ranked[0]?.bankId).toBe(id);
    expect(result.uncovered).toBe(0);
  });
  it("retains a late bank with its reason and fills the remaining need using fewer substitutes", () => {
    const r = rank("B-", 4, seed, 45);
    expect(r.late).toMatchObject([
      { bankId: "hillview", minutesLate: 5, reason: expect.stringContaining("5 min late") },
    ]);
    expect(r.ranked.map((b) => b.bankId)).toEqual(["northgate", "riverside"]);
    expect(r.recommendation).toMatchObject({
      kind: "single",
      legs: [
        {
          lines: [
            { group: "B-", units: 2 },
            { group: "O-", units: 2 },
          ],
        },
      ],
    });
  });
  it("accepts arrival in the exact deadline minute, including an offset and different seconds", () => {
    const result = rankBanks(
      { recipient: "B-", units: 4, neededBy: "2026-12-20T14:20:02+05:30" },
      seed,
      now,
    );
    expect(result.ranked[0]?.bankId).toBe("hillview");
    expect(rank("O-", 4, seed, 19)).toMatchObject({
      ranked: [],
      recommendation: null,
      uncovered: 4,
    });
  });
  it("splits nine O− units and recomputes from the banks that answered", () => {
    const r = rank("O-", 9);
    expect(r.recommendation).toMatchObject({
      kind: "split",
      travelMinutes: 35,
      legs: [
        { bankId: "riverside", units: 8 },
        { bankId: "northgate", units: 1 },
      ],
    });
    expect(
      rank(
        "O-",
        9,
        seed.filter((o) => o.bankId !== "northgate"),
      ).recommendation?.legs,
    ).toMatchObject([
      { bankId: "riverside", units: 8 },
      { bankId: "hillview", units: 1 },
    ]);
    expect(
      rank(
        "O-",
        9,
        seed.filter((o) => o.bankId !== "riverside"),
      ),
    ).toMatchObject({ uncovered: 1, recommendation: null });
    expect(rank("O-", 9, seed, 34)).toMatchObject({ uncovered: 1, recommendation: null });
  });
});
describe("ranking priorities", () => {
  // docs/blood_bridge.md 10.3, rule 4: up-to-date stock before stock that may be out of
  // date, only between offers rules 1 to 3 rank equally, and before travel time (rule 5).
  const stale = (o: Offer): Offer => ({ ...o, updatedAt: at(-61) });
  it("ranks a fresh bank above a nearer one whose stock may be out of date", () => {
    const r = rank("O-", 2, [stale(offer("near", "O-", 4, 10)), offer("far", "O-", 4, 50)]);
    expect(r.ranked.map((b) => [b.bankId, b.stale])).toEqual([
      ["far", false],
      ["near", true],
    ]);
    expect(r.recommendation?.legs[0]?.bankId).toBe("far");
    // 60 minutes is still up to date: travel decides again.
    const edge = [{ ...offer("near", "O-", 4, 10), updatedAt: at(-60) }, offer("far", "O-", 4, 50)];
    expect(rank("O-", 2, edge).recommendation?.legs[0]?.bankId).toBe("near");
  });
  it("splits across fresh banks before one that may be out of date", () => {
    const r = rank("O-", 5, [
      stale(offer("near", "O-", 3, 10)),
      offer("mid", "O-", 3, 30),
      offer("far", "O-", 3, 50),
    ]);
    expect(r.recommendation?.legs.map((l) => [l.bankId, l.units])).toEqual([
      ["mid", 3],
      ["far", 2],
    ]);
    // Needed to cover the request, stale stock is used for as few units as possible.
    const needed = rank("O-", 5, [stale(offer("near", "O-", 3, 10)), offer("mid", "O-", 3, 30)]);
    expect(needed.recommendation?.legs.map((l) => [l.bankId, l.units])).toEqual([
      ["near", 2],
      ["mid", 3],
    ]);
  });
  it("never lets freshness outrank an exact match or full supply", () => {
    expect(
      rank("A+", 2, [stale(offer("exact", "A+", 4)), offer("fresh", "O-", 4)]).ranked[0]?.bankId,
    ).toBe("exact");
    expect(
      rank("O-", 4, [stale(offer("all", "O-", 4)), offer("some", "O-", 2)]).ranked[0]?.bankId,
    ).toBe("all");
  });
  it("sorts incomplete banks by exact units before substitute volume", () => {
    const r = rank("B-", 5, [offer("a", "O-", 4), offer("b", "B-", 1)]);
    expect(r.ranked.map((b) => b.bankId)).toEqual(["b", "a"]);
    expect(r.recommendation?.kind).toBe("split");
  });
  it("uses earlier expiry once a third bank sets the same last arrival", () => {
    const r = rank("O-", 5, [
      offer("a", "O-", 1, 10, 9),
      offer("b", "O-", 2, 15, 4),
      offer("c", "O-", 3, 25, 2),
    ]);
    expect(r.recommendation?.legs.map((l) => [l.bankId, l.units])).toEqual([
      ["b", 2],
      ["c", 3],
    ]);
  });
  it("reports exact stock and travel from the chosen offer", () => {
    expect(rank("O-", 4).recommendation?.reason).toBe(
      "Riverside Blood Bank is 20 min away and has all 4 O− units.",
    );
  });
  it("prefers one complete bank even over an exact split, including multiple substitute groups", () => {
    const r = rank("A+", 4, [
      offer("a", "A+", 2),
      offer("b", "A+", 2),
      offer("c", "A-", 1),
      offer("c", "O+", 3),
      offer("c", "O-", 6),
    ]);
    expect(r.recommendation).toMatchObject({
      kind: "single",
      legs: [
        {
          bankId: "c",
          lines: [
            { group: "A-", units: 1 },
            { group: "O+", units: 3 },
          ],
        },
      ],
    });
  });
  it("keeps O− last and chooses more exact units before travel or expiry", () => {
    const r = rank("A+", 5, [
      offer("a", "A+", 2, 10),
      offer("b", "O-", 3, 15),
      offer("c", "O+", 3, 25),
      offer("d", "A+", 2, 40),
    ]);
    expect(r.recommendation?.legs.map((l) => [l.bankId, l.units])).toEqual([
      ["a", 2],
      ["c", 1],
      ["d", 2],
    ]);
  });
  it("uses latest arrival before expiry and compares expiry only for allocated stock", () => {
    const a = offer("a", "O-", 2, 10, 9);
    const b = offer("b", "O-", 2, 20, 3);
    const c = offer("c", "O-", 2, 30, 1);
    expect(rank("O-", 3, [a, b, c]).recommendation?.legs.map((l) => l.units)).toEqual([1, 2]);
    expect(rank("O-", 2, [a, b, c]).ranked[0]?.bankId).toBe("a");
    expect(rank("O-", 2, [a, { ...b, travelMinutes: 10 }]).ranked[0]?.bankId).toBe("b");
    expect(
      rank("A+", 2, [
        offer("a", "A+", 2, 10, 6),
        offer("a", "O-", 1, 10, 1),
        offer("b", "A+", 2, 10, 3),
      ]).ranked[0]?.bankId,
    ).toBe("b");
  });
  it("breaks otherwise equal splits by fewer banks then stable IDs", () => {
    const r = rank("O-", 4, [
      offer("a", "O-", 1),
      offer("d", "O-", 2),
      offer("c", "O-", 2),
      offer("b", "O-", 2),
    ]);
    expect(r.recommendation?.legs.map((l) => l.bankId)).toEqual(["b", "c"]);
  });
  it("keeps the warning on stale stock that still ranks first for coverage", () => {
    const r = rank("O-", 2, [
      { ...offer("a", "O-", 2, 10), updatedAt: at(-61) },
      offer("b", "O-", 1),
    ]);
    expect(r.ranked[0]).toMatchObject({ bankId: "a", stale: true, rows: [{ stale: true }] });
    expect(r.ranked[0]?.rows[0]?.reasons).toContain("Stock may be out of date.");
  });
});
describe("invalid or repeated reports", () => {
  it("never sums duplicate rows or trusts conflicting counts and travel times", () => {
    const a = offer("a", "O-", 2);
    expect(rank("O-", 4, [a, { ...a }])).toMatchObject({ uncovered: 2, recommendation: null });
    for (const conflict of [
      { ...a, unitsAvailable: 0 },
      { ...a, group: "A-" as const, travelMinutes: 4 },
      { ...a, bankName: "Other" },
    ]) {
      const r = rank("O-", 1, [a, conflict]);
      expect(r.ranked).toEqual([]);
      expect(r.excluded.map((row) => row.code)).toEqual(["malformed", "malformed"]);
    }
  });
  it("excludes incompatible, empty, expired and malformed stock with reasons", () => {
    const r = rank("O-", 2, [
      offer("a", "A-", 8),
      offer("b", "O-", 0),
      { ...offer("c", "O-", 2), earliestExpiry: at(120) },
      { ...offer("d", "O-", 2), earliestExpiry: "2027-02-30" },
      offer("e", "O-", 1.5),
      offer("f", "O-", 3, -1),
    ]);
    expect(r.excluded.map((row) => row.code).sort()).toEqual([
      "expires_before_needed",
      "incompatible",
      "malformed",
      "malformed",
      "malformed",
      "no_units",
    ]);
    expect(r.excluded.every((row) => row.reason.length > 0)).toBe(true);
    expect(r.uncovered).toBe(2);
  });
  it("rejects invalid requests before allocating", () => {
    for (const units of [0, 1.5, 11, NaN]) expect(() => rank("A+", units)).toThrow(RangeError);
    expect(() =>
      rankBanks({ recipient: "O-", units: 1, neededBy: "2026-02-31T00:00Z" }, seed, now),
    ).toThrow(RangeError);
  });
});
it("is invariant to reply order and never overallocates, reuses a bank or mixes incompatible groups", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...BLOOD_GROUPS),
      fc.integer({ min: 1, max: 10 }),
      fc.shuffledSubarray(seed, { minLength: 0, maxLength: seed.length }),
      (recipient, units, offers) => {
        const r = rank(recipient, units, offers);
        expect(rank(recipient, units, [...offers].reverse())).toEqual(r);
        const compatible = offers.filter((o) => isCompatible(recipient, o.group));
        const total = compatible.reduce((n, o) => n + o.unitsAvailable, 0);
        expect(r.uncovered).toBe(Math.max(0, units - total));
        if (!r.recommendation) {
          expect(total).toBeLessThan(units);
          return;
        }
        const legs = r.recommendation.legs;
        expect(new Set(legs.map((l) => l.bankId)).size).toBe(legs.length);
        expect(legs.reduce((n, l) => n + l.units, 0)).toBe(units);
        for (const leg of legs) {
          expect(leg.lines.reduce((n, l) => n + l.units, 0)).toBe(leg.units);
          for (const line of leg.lines) {
            const source = compatible.find(
              (o) => o.group === line.group && o.bankId === leg.bankId,
            );
            expect(line.units).toBeGreaterThan(0);
            expect(source?.unitsAvailable).toBeGreaterThanOrEqual(line.units);
          }
        }
      },
    ),
  );
});

describe("what can be held", () => {
  it("offers each ranked bank's stock when all banks together are short", () => {
    const short = rank("O-", 4, [offer("a", "O-", 2, 20), offer("b", "O-", 1, 10)]);
    expect(short).toMatchObject({ recommendation: null, uncovered: 1 });
    expect(holdable(short).map((l) => [l.bankId, l.units])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
  });
  it("offers only the recommended legs when the request can be covered", () => {
    const full = rank("O-", 4, [offer("a", "O-", 4), offer("b", "O-", 1)]);
    expect(holdable(full).map((l) => l.bankId)).toEqual(["a"]);
  });
  it("offers nothing from late or incompatible banks", () => {
    expect(holdable(rank("O-", 4, [offer("a", "O-", 2, 300), offer("b", "O+", 9)]))).toEqual([]);
  });
  it("never offers more than the request needs", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        fc.array(fc.integer({ min: 1, max: 6 }), { maxLength: 4 }),
        (units, stock) => {
          const r = rank(
            "O-",
            units,
            stock.map((n, i) => offer("b" + i, "O-", n)),
          );
          const held = holdable(r).reduce((n, l) => n + l.units, 0);
          expect(held).toBe(units - r.uncovered);
        },
      ),
    );
  });
});

describe("freshness counts only the groups an offer takes units from", () => {
  const old = (o: Offer): Offer => ({ ...o, updatedAt: at(-300) });
  const warned = (r: ReturnType<typeof rank>) =>
    r.ranked.map((b) => [b.bankId, b.stale, staleGroups(b.lines, b.rows)]);

  it("one bank: a stale group it doesn't use changes nothing", () => {
    const r = rank("O+", 4, [
      offer("near", "O+", 6, 10),
      old(offer("near", "O-", 5, 10)),
      offer("far", "O+", 6, 50),
    ]);
    expect(warned(r)).toEqual([
      ["near", false, []],
      ["far", false, []],
    ]);
    expect(r.recommendation).toMatchObject({ kind: "single", legs: [{ bankId: "near" }] });
  });
  it("one bank: a stale group it does use is named and ranks below equal fresh stock", () => {
    const r = rank("O+", 4, [
      old(offer("near", "O+", 6, 10)),
      offer("near", "O-", 5, 10),
      offer("far", "O+", 6, 50),
    ]);
    expect(warned(r)).toEqual([
      ["far", false, []],
      ["near", true, ["O+"]],
    ]);
  });
  it("one bank: a stale substitute counts once the offer needs it", () => {
    const stock = [offer("near", "O+", 3, 10), old(offer("near", "O-", 5, 10))];
    expect(warned(rank("O+", 3, stock))).toEqual([["near", false, []]]);
    expect(warned(rank("O+", 4, stock))).toEqual([["near", true, ["O-"]]]);
  });
  it.each([
    ["unused", 7, []],
    ["used", 10, ["O-"]],
  ] as const)("split: a stale %s group", (_, units, stale) => {
    const r = rank("O+", units, [
      offer("a", "O+", 3, 10),
      old(offer("a", "O-", 3, 10)),
      offer("b", "O+", 4, 20),
    ]);
    expect(r.recommendation?.kind).toBe("split");
    const leg = r.recommendation!.legs.find((l) => l.bankId === "a")!;
    const { rows } = r.ranked.find((b) => b.bankId === "a")!;
    expect(leg.stale).toBe(stale.length > 0);
    expect(staleGroups(leg.lines, rows)).toEqual(stale);
  });
});
