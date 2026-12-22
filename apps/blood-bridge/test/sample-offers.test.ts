import { BLOOD_GROUPS, isCompatible, rankOffers } from "@bb/blood-rules";
import { OfferSchema, type DeskRequest } from "@bb/schemas";
import { describe, expect, it } from "vitest";
import { sampleOffers } from "../src/sample/offers.js";
import { BANKS } from "../src/sites.js";

const NOW = new Date("2026-12-18T08:00:00Z");

describe("sample offers", () => {
  it.each(BLOOD_GROUPS)(
    "for a %s patient: valid offers that show each ranking case",
    (recipient) => {
      const request: DeskRequest = {
        recipient,
        component: "red_cells",
        units: 3,
        neededBy: "2026-12-18T10:00:00Z",
        urgency: "urgent",
      };
      const offers = sampleOffers(request, NOW);
      for (const offer of offers) expect(OfferSchema.safeParse(offer).success).toBe(true);

      const compatible = offers.filter((o) => isCompatible(recipient, o.group));
      const { ranked, excluded } = rankOffers(request, compatible, NOW);
      expect(ranked[0]!.exactMatch).toBe(true);
      expect(ranked.some((r) => !r.coversAll)).toBe(true);
      expect(ranked.some((r) => r.stale)).toBe(false);
      expect(
        rankOffers(request, compatible, new Date(NOW.getTime() + 61 * 60000)).ranked.every(
          (r) => r.stale,
        ),
      ).toBe(true);
      if (recipient !== "O-")
        expect(excluded.map((e) => e.code)).toContain("expires_before_needed");
      // Every group but AB+ also gets one offer that code must refuse.
      expect(offers.length - compatible.length).toBe(recipient === "AB+" ? 0 : 1);
    },
  );

  it("uses each connected bank's own name and travel time", () => {
    const request: DeskRequest = {
      recipient: "A+",
      component: "red_cells",
      units: 3,
      neededBy: "2026-12-18T10:00:00Z",
      urgency: "urgent",
    };
    const offers = sampleOffers(request, NOW);
    expect(new Set(offers.map((o) => o.bankId))).toEqual(new Set(BANKS.map((b) => b.id)));
    for (const { bankId, bankName, travelMinutes } of offers) {
      const bank = BANKS.find((b) => b.id === bankId)!;
      expect({ bankName, travelMinutes }).toEqual({
        bankName: bank.name,
        travelMinutes: bank.travelMinutes,
      });
    }
  });
});
