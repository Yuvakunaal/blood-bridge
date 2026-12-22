import { BLOOD_GROUPS, donorsFor, type BloodGroup } from "@bb/blood-rules";
import type { DeskRequest, OfferInput } from "@bb/schemas";
import { BANKS, NORTHGATE } from "../sites.js";

/*
 * Sample answers from the three connected banks, under their own names and travel times, so the results board and the ranking can be
 * tried without the assistant. Clearly labelled on screen as sample offers. In the full
 * flow, each bank's own agent answers from that bank's stock.
 *
 * They are built to show every ranking rule: an exact match, a partial supply, units
 * that expire before they are needed (excluded by code), different update times, and one group the
 * patient cannot take, which code refuses to record.
 */

function source(id: string) {
  const bank = BANKS.find((b) => b.id === id)!;
  return { bankId: bank.id, bankName: bank.name, travelMinutes: bank.travelMinutes };
}
const RIVERSIDE = source("riverside");
const HILLVIEW = source("hillview");

function isoDate(at: Date, days: number): string {
  return new Date(at.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

function minutesAgo(at: Date, minutes: number): string {
  return new Date(at.getTime() - minutes * 60_000).toISOString();
}

/** A group the patient cannot take, to show that code refuses it. Null for AB+. */
function incompatibleFor(recipient: BloodGroup): BloodGroup | null {
  const allowed = donorsFor(recipient);
  return BLOOD_GROUPS.find((g) => !allowed.includes(g)) ?? null;
}

export function sampleOffers(request: DeskRequest, now: Date): OfferInput[] {
  const donors = donorsFor(request.recipient);
  const exact = donors[0]!;
  const firstSubstitute = donors[1] ?? null;
  const neededBy = new Date(request.neededBy);
  const offers: OfferInput[] = [
    {
      bankId: NORTHGATE.id,
      bankName: NORTHGATE.name,
      group: exact,
      unitsAvailable: Math.max(request.units, 6),
      earliestExpiry: isoDate(now, 9),
      travelMinutes: NORTHGATE.travelMinutes,
      updatedAt: minutesAgo(now, 4),
    },
    {
      ...RIVERSIDE,
      group: exact,
      unitsAvailable: Math.max(1, request.units - 1),
      earliestExpiry: isoDate(now, 2),
      updatedAt: minutesAgo(now, 11),
    },
    {
      ...HILLVIEW,
      group: exact,
      unitsAvailable: request.units,
      earliestExpiry: isoDate(now, 14),
      updatedAt: minutesAgo(now, 25),
    },
  ];
  if (firstSubstitute) {
    offers.push({
      ...RIVERSIDE,
      group: firstSubstitute,
      unitsAvailable: request.units + 2,
      // Expires half an hour before it is needed: ranking excludes it.
      earliestExpiry: new Date(neededBy.getTime() - 30 * 60_000).toISOString(),
      updatedAt: minutesAgo(now, 11),
    });
  }
  if (exact !== "O-") {
    offers.push({
      bankId: NORTHGATE.id,
      bankName: NORTHGATE.name,
      group: "O-",
      unitsAvailable: 4,
      earliestExpiry: isoDate(now, 6),
      travelMinutes: NORTHGATE.travelMinutes,
      updatedAt: minutesAgo(now, 4),
    });
  }
  const wrong = incompatibleFor(request.recipient);
  if (wrong) {
    offers.push({
      ...HILLVIEW,
      group: wrong,
      unitsAvailable: 8,
      earliestExpiry: isoDate(now, 10),
      updatedAt: minutesAgo(now, 25),
    });
  }
  return offers;
}

// Only the three fictional M1 sources have page-relative sample times.
// Other offers retain the timestamps they actually reported.
export function sampleUpdate(bankId: string, group: BloodGroup, now: Date) {
  const offset =
    bankId === "riverside"
      ? 11
      : bankId === "hillview"
        ? 25
        : bankId === NORTHGATE.id
          ? NORTHGATE.seed.stock.find((row) => row.group === group)?.updatedMinutesAgo
          : undefined;
  return offset === undefined ? undefined : minutesAgo(now, offset);
}
