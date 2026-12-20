import { isCompatible } from "./compatibility.js";
import { formatGroup, type BloodGroup } from "./groups.js";
import type { RankedOffer } from "./rank.js";

export interface Allocation {
  group: BloodGroup;
  units: number;
}

/** Use only eligible ranked stock at the winning bank. Fill the exact group first. */
export function allocation(ranked: RankedOffer[], recipient: BloodGroup, needed: number) {
  const first = ranked[0]?.offer;
  const lines: Allocation[] = [];
  for (const { offer } of ranked) {
    if (
      !first ||
      offer.bankId !== first.bankId ||
      !isCompatible(recipient, offer.group) ||
      lines.some((line) => line.group === offer.group)
    )
      continue;
    const units = Math.min(needed, offer.unitsAvailable);
    if (units > 0) lines.push({ group: offer.group, units });
    needed -= units;
    if (!needed || first.group !== recipient) break;
  }
  return lines;
}

export function quantities(lines: Allocation[]) {
  return lines.map((l) => `${l.units} ${formatGroup(l.group)}`).join(" + ");
}

/** Take the preferred donor groups at one bank, even if the exact group is absent.
 * Rows are eligible, unique per group and sorted by donor preference. */
export function takeStock(rows: readonly RankedOffer[], units: number) {
  const lines: Allocation[] = [];
  for (const { offer } of rows) {
    if (!units) break;
    const take = Math.min(units, offer.unitsAvailable);
    lines.push({ group: offer.group, units: take });
    units -= take;
  }
  return lines;
}
