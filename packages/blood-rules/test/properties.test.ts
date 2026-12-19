import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BLOOD_GROUPS,
  donorsFor,
  formatGroup,
  isCompatible,
  normalizeBloodGroup,
  rankOffers,
  type BloodGroup,
  type Offer,
} from "../src/index.js";

const group = fc.constantFrom(...BLOOD_GROUPS);

/** Antigens on the red cell: A, B and D (Rh). An independent model of compatibility. */
function antigens(g: string): Set<string> {
  const set = new Set<string>();
  if (g.startsWith("A")) set.add("A");
  if (g.startsWith("B") || g.startsWith("AB")) set.add("B");
  if (g.endsWith("+")) set.add("D");
  return set;
}

describe("compatibility properties", () => {
  it("compatible exactly when the donor carries no antigen the patient lacks", () => {
    fc.assert(
      fc.property(group, group, (recipient, donor) => {
        const patient = antigens(recipient);
        const expected = [...antigens(donor)].every((a) => patient.has(a));
        expect(isCompatible(recipient, donor)).toBe(expected);
      }),
    );
  });

  it("an Rh-negative patient never gets Rh-positive units", () => {
    fc.assert(
      fc.property(group, (recipient) => {
        if (recipient.endsWith("-")) {
          expect(donorsFor(recipient).every((d) => d.endsWith("-"))).toBe(true);
        }
      }),
    );
  });

  it("O− can be given to everyone, and AB+ can receive from everyone", () => {
    fc.assert(
      fc.property(group, (g) => {
        expect(isCompatible(g, "O-")).toBe(true);
        expect(isCompatible("AB+", g)).toBe(true);
      }),
    );
  });
});

describe("normalising properties", () => {
  it("never throws, and only ever returns a standard group", () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string(), fc.string({ unit: "grapheme" }), fc.anything()),
        (input) => {
          const result = normalizeBloodGroup(input);
          if (result.ok) {
            expect(BLOOD_GROUPS).toContain(result.group);
          } else {
            expect(result.question.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("junk with no A, B or O in it never maps to a group", () => {
    const junk = fc.string({
      unit: fc.constantFrom(..."cdefghijklmnpqrstuvwxyzCDEFGHIJKLMNPQRSTUVWXYZ0123456789 +-.,:()−"),
    });
    fc.assert(
      fc.property(junk, (input) => {
        expect(normalizeBloodGroup(input).ok).toBe(false);
      }),
      { numRuns: 2000 },
    );
  });

  it("each group, with extra spaces and any letter case, reads back as itself", () => {
    fc.assert(
      fc.property(group, fc.boolean(), fc.boolean(), (g, display, upper) => {
        let text = display ? formatGroup(g) : g;
        text = upper ? text.toUpperCase() : text.toLowerCase();
        expect(normalizeBloodGroup(` ${text.slice(0, -1)} ${text.slice(-1)} `)).toEqual({
          ok: true,
          group: g,
        });
      }),
    );
  });
});

describe("ranking properties", () => {
  const NOW = new Date("2026-12-18T08:00:00Z");
  const neededBy = "2026-12-18T09:00:00Z";
  const offerArb: fc.Arbitrary<Offer> = fc.record({
    bankId: fc.constantFrom("north", "river", "hill", "east"),
    bankName: fc.constantFrom("Northgate", "Riverside", "Hillview", "Eastside"),
    group,
    unitsAvailable: fc.integer({ min: 0, max: 12 }),
    earliestExpiry: fc.constantFrom(
      "2026-12-18T08:30:00Z",
      "2026-12-19",
      "2026-12-24",
      "2027-01-05",
    ),
    travelMinutes: fc.integer({ min: 0, max: 120 }),
    updatedAt: fc.constantFrom(
      "2026-12-18T07:58:00Z",
      "2026-12-18T07:00:00Z",
      "2026-12-17T20:00:00Z",
    ),
  });

  it("every offer is either ranked or excluded; ranked offers are compatible, in stock and valid when needed", () => {
    fc.assert(
      fc.property(
        group,
        fc.integer({ min: 1, max: 10 }),
        fc.array(offerArb, { maxLength: 12 }),
        (recipient, units, offers) => {
          const { ranked, excluded } = rankOffers({ recipient, units, neededBy }, offers, NOW);
          expect(ranked.length + excluded.length).toBe(offers.length);
          for (const r of ranked) {
            expect(isCompatible(recipient, r.offer.group)).toBe(true);
            expect(r.offer.unitsAvailable).toBeGreaterThan(0);
            expect(Date.parse(r.offer.earliestExpiry)).toBeGreaterThan(Date.parse(neededBy));
          }
        },
      ),
    );
  });

  it("exact matches always come before substitutes, and substitutes keep table order", () => {
    fc.assert(
      fc.property(group, fc.array(offerArb, { maxLength: 12 }), (recipient: BloodGroup, offers) => {
        const prefs = rankOffers({ recipient, units: 2, neededBy }, offers, NOW).ranked.map(
          (r) => r.preference,
        );
        expect(prefs).toEqual([...prefs].sort((a, b) => a - b));
      }),
    );
  });

  it("at the same match level, substitute place and supply, fresh stock always comes before stale stock", () => {
    fc.assert(
      fc.property(group, fc.array(offerArb, { maxLength: 12 }), (recipient: BloodGroup, offers) => {
        const ranked = rankOffers({ recipient, units: 2, neededBy }, offers, NOW).ranked;
        for (let i = 0; i < ranked.length; i++) {
          for (let j = i + 1; j < ranked.length; j++) {
            const [a, b] = [ranked[i]!, ranked[j]!];
            if (a.preference === b.preference && a.coversAll === b.coversAll) {
              expect(a.stale && !b.stale).toBe(false);
            }
          }
        }
      }),
    );
  });

  it("the result does not depend on the order offers arrive in", () => {
    fc.assert(
      fc.property(
        group,
        fc.array(offerArb, { maxLength: 10 }),
        fc.integer(),
        (recipient, offers, seed) => {
          const shuffled = [...offers].sort(
            (a, b) =>
              ((JSON.stringify(a).length * 31 + seed) % 7) -
              ((JSON.stringify(b).length * 17 + seed) % 5),
          );
          const key = (list: Offer[]) =>
            rankOffers({ recipient, units: 2, neededBy }, list, NOW).ranked.map((r) =>
              JSON.stringify(r.offer),
            );
          const a = key(offers);
          const b = key(shuffled);
          expect(a).toEqual(b);
        },
      ),
    );
  });
});
