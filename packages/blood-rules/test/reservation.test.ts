import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BLOOD_GROUPS,
  allocation,
  isCompatible,
  quantities,
  rankOffers,
  type BloodGroup,
  type Offer,
  type RankedOffer,
} from "../src/index.js";

/*
 * How code splits one reservation across groups at the ranked bank: the patient's own
 * group first, then compatible substitutes in ranking order, never an incompatible group,
 * never a second bank, and never more units than the request needs.
 */

const NOW = new Date("2026-12-18T08:00:00Z");
const NEEDED_BY = "2026-12-18T14:00:00Z";

const offer = (bankId: string, group: BloodGroup, unitsAvailable: number): Offer => ({
  bankId,
  bankName: bankId === "northgate" ? "Northgate Blood Centre" : "Riverside Blood Bank",
  group,
  unitsAvailable,
  earliestExpiry: "2026-12-27",
  travelMinutes: bankId === "northgate" ? 35 : 12,
  updatedAt: "2026-12-18T07:56:00Z",
});

const ranked = (recipient: BloodGroup, units: number, offers: Offer[]) =>
  rankOffers({ recipient, units, neededBy: NEEDED_BY }, offers, NOW).ranked;

describe("one reservation across groups", () => {
  it("3 B− asked, 2 B− and 6 O− in stock: 2 B− then 1 O−", () => {
    const lines = allocation(
      ranked("B-", 3, [offer("northgate", "B-", 2), offer("northgate", "O-", 6)]),
      "B-",
      3,
    );
    expect(lines).toEqual([
      { group: "B-", units: 2 },
      { group: "O-", units: 1 },
    ]);
    expect(quantities(lines)).toBe("2 B− + 1 O−");
  });

  it("takes the exact group alone when it covers the request", () => {
    expect(
      allocation(
        ranked("B-", 2, [offer("northgate", "B-", 2), offer("northgate", "O-", 6)]),
        "B-",
        2,
      ),
    ).toEqual([{ group: "B-", units: 2 }]);
  });

  it("never adds a group the compatibility code refuses, even if one is passed in", () => {
    const real = ranked("B-", 3, [offer("northgate", "B-", 2)]);
    // A forged entry for A+, which a B− patient cannot receive.
    const forged = { ...real[0]!, offer: offer("northgate", "A+", 9) } as RankedOffer;
    expect(allocation([...real, forged], "B-", 3)).toEqual([{ group: "B-", units: 2 }]);
  });

  it("stays at the ranked bank and never adds another bank's units", () => {
    const lines = allocation(
      ranked("B-", 3, [
        offer("northgate", "B-", 2),
        offer("riverside", "O-", 6),
        offer("northgate", "O-", 1),
      ]),
      "B-",
      3,
    );
    expect(lines).toEqual([
      { group: "B-", units: 2 },
      { group: "O-", units: 1 },
    ]);
  });

  it("holds for any request: compatible, exact group first, one bank, at most the units needed", () => {
    const group = fc.constantFrom(...BLOOD_GROUPS);
    fc.assert(
      fc.property(
        group,
        fc.integer({ min: 1, max: 10 }),
        fc.array(
          fc.record({
            bank: fc.constantFrom("northgate", "riverside"),
            group,
            units: fc.integer({ min: 0, max: 12 }),
          }),
          { maxLength: 8 },
        ),
        (recipient, units, stock) => {
          const offers = stock.map((s) => offer(s.bank, s.group, s.units));
          const list = ranked(recipient, units, offers);
          const lines = allocation(list, recipient, units);
          const total = lines.reduce((n, l) => n + l.units, 0);
          expect(total).toBeLessThanOrEqual(units);
          for (const line of lines) {
            expect(isCompatible(recipient, line.group)).toBe(true);
            expect(line.units).toBeGreaterThan(0);
          }
          expect(new Set(lines.map((l) => l.group)).size).toBe(lines.length);
          // Every line comes from the bank that ranks first, within what it offered.
          for (const line of lines) {
            const source = list.find(
              (r) => r.offer.bankId === list[0]!.offer.bankId && r.offer.group === line.group,
            );
            expect(source).toBeDefined();
            expect(line.units).toBeLessThanOrEqual(source!.offer.unitsAvailable);
          }
          // A substitute is used only after the patient's own group, when that ranks first.
          if (lines.length > 1) expect(lines[0]!.group).toBe(recipient);
        },
      ),
    );
  });
});
