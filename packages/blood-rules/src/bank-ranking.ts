import { donorsFor } from "./compatibility.js";
import { isBloodGroup, type BloodGroup } from "./groups.js";
import { MAX_UNITS } from "./request.js";
import {
  malformedReason,
  rankOffers,
  validDate,
  type Offer,
  type RankedOffer,
  type RankRequest,
  type ExcludedOffer,
} from "./rank.js";
import { takeStock, quantities, type Allocation } from "./reservation.js";

export interface BankAllocation {
  bankId: string;
  bankName: string;
  travelMinutes: number;
  lines: Allocation[];
  units: number;
  exactUnits: number;
  earliestExpiry: string;
  stale: boolean;
}

export interface BankRanking {
  ranked: (BankAllocation & { rows: RankedOffer[]; reason: string })[];
  late: {
    bankId: string;
    bankName: string;
    travelMinutes: number;
    minutesLate: number;
    reason: string;
    offers: Offer[];
  }[];
  excluded: ExcludedOffer[];
  recommendation: {
    kind: "single" | "split";
    legs: BankAllocation[];
    travelMinutes: number;
    reason: string;
  } | null;
  uncovered: number;
}

/**
 * What each bank can hold for this request: the recommended bank or split, or, when stock
 * is short everywhere, all that each ranked bank has. A shortfall means the ranked banks
 * together have less than the need, so these legs never add up to more than it.
 */
export function holdable(ranking: BankRanking): BankAllocation[] {
  return ranking.recommendation?.legs ?? ranking.ranked;
}

const MINUTE = 60_000;
const textOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function rowKey(o: Offer) {
  return JSON.stringify([
    o?.bankId,
    o?.bankName,
    o?.travelMinutes,
    o?.group,
    o?.unitsAvailable,
    o?.earliestExpiry,
    o?.updatedAt,
  ]);
}

// A bank reports one snapshot per group. Never sum repeats or choose a
// convenient value from conflicting reports, including zero or expired rows.
function snapshots(offers: readonly Offer[], excluded: ExcludedOffer[]) {
  const banks = new Map<string, Offer[]>();
  for (const offer of [...offers].sort((a, b) => textOrder(rowKey(a), rowKey(b)))) {
    const reason = malformedReason(offer);
    if (
      reason ||
      !Number.isSafeInteger(offer.travelMinutes) ||
      offer.bankId.trim() !== offer.bankId
    ) {
      excluded.push({
        offer,
        code: "malformed",
        reason: reason ?? "Invalid bank ID or travel minutes.",
      });
      continue;
    }
    const rows = banks.get(offer.bankId) ?? [];
    rows.push(offer);
    banks.set(offer.bankId, rows);
  }
  const result: Offer[][] = [];
  for (const rows of banks.values()) {
    const first = rows[0]!;
    const inconsistent = rows.some(
      (o) => o.bankName !== first.bankName || o.travelMinutes !== first.travelMinutes,
    );
    const unique = new Map<string, Offer>();
    const conflicts = new Set<string>();
    for (const row of rows) {
      const prior = unique.get(row.group);
      if (prior && rowKey(row) !== rowKey(prior)) conflicts.add(row.group);
      unique.set(row.group, row);
    }
    for (const offer of rows) {
      if (inconsistent || conflicts.has(offer.group)) {
        excluded.push({
          offer,
          code: "malformed",
          reason: inconsistent
            ? "Conflicting bank names or travel times."
            : "Conflicting stock for the same bank and group.",
        });
        unique.delete(offer.group);
      }
    }
    if (unique.size) result.push([...unique.values()]);
  }
  return result;
}

/**
 * The groups an offer actually takes units from whose stock may be out of date. Freshness
 * is judged on these alone (rule 4): old stock the offer leaves alone is no reason to warn.
 */
export function staleGroups(
  lines: readonly Allocation[],
  rows: readonly RankedOffer[],
): BloodGroup[] {
  return rows
    .filter((r) => r.stale && lines.some((l) => l.group === r.offer.group && l.units > 0))
    .map((r) => r.offer.group);
}

function leg(rows: RankedOffer[], units: number): BankAllocation {
  const { bankId, bankName, travelMinutes } = rows[0]!.offer;
  const lines = takeStock(rows, units);
  const used = rows.slice(0, lines.length);
  const earliestExpiry = used
    .map((r) => r.offer.earliestExpiry)
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0]!;
  return {
    bankId,
    bankName,
    travelMinutes,
    lines,
    units: lines.reduce((sum, l) => sum + l.units, 0),
    exactUnits: rows[0]!.exactMatch ? lines[0]!.units : 0,
    earliestExpiry,
    stale: staleGroups(lines, rows).length > 0,
  };
}

interface Plan {
  legs: BankAllocation[];
  travelMinutes: number;
  counts: number[];
  /** Units taken from stock that may be out of date. */
  stale: number;
  expiries: number[];
}

function compareNumbers(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

// After full coverage, count preferred donors first (rules 1 and 2), then take as few
// units as possible from stock that may be out of date (rule 4), then minimize the last
// arrival (rule 5). Compare expiry dates per allocated unit, not unused stock.
function compare(a: Plan, b: Plan, includeTravel = true) {
  const order =
    compareNumbers(b.counts, a.counts) ||
    a.stale - b.stale ||
    (includeTravel ? a.travelMinutes - b.travelMinutes : 0) ||
    compareNumbers(a.expiries, b.expiries) ||
    a.legs.length - b.legs.length;
  if (order) return order;
  for (const [i, left] of a.legs.entries()) {
    const right = b.legs[i]!;
    const tie = textOrder(left.bankId, right.bankId) || right.units - left.units;
    if (tie) return tie;
  }
  return 0;
}

function extend(base: Plan, part: BankAllocation, rows: RankedOffer[]): Plan {
  const counts = base.counts.slice();
  const expiries = base.expiries.slice();
  let stale = base.stale;
  for (const [i, line] of part.lines.entries()) {
    const row = rows[i]!;
    counts[row.preference] = counts[row.preference]! + line.units;
    if (row.stale) stale += line.units;
    for (let n = 0; n < line.units; n++) expiries.push(Date.parse(row.offer.earliestExpiry));
  }
  return {
    legs: [...base.legs, part],
    travelMinutes: part.travelMinutes,
    counts,
    stale,
    expiries: expiries.sort((a, b) => a - b),
  };
}

function reasonFor(part: BankAllocation, needed: number) {
  const amount = quantities(part.lines);
  const supply =
    part.exactUnits === needed && needed > 1
      ? `has all ${amount} units`
      : `can supply ${amount}${part.units < needed ? `, leaving ${needed - part.units} short` : ""}`;
  return `${part.bankName} is ${part.travelMinutes} min away and ${supply}.`;
}

/** Rank whole banks independently of the legacy per-row desk ordering.
 * Inputs must be tied to the signed request and authenticated bank by the caller. */
export function rankBanks(request: RankRequest, offers: readonly Offer[], now: Date): BankRanking {
  const { recipient, units, neededBy } = request;
  if (
    !isBloodGroup(recipient) ||
    !Number.isInteger(units) ||
    units < 1 ||
    units > MAX_UNITS ||
    !Number.isFinite(now.getTime()) ||
    typeof neededBy !== "string" ||
    !validDate(neededBy) ||
    !neededBy.includes("T")
  )
    throw new RangeError("Invalid request or clock for bank ranking.");
  const deadline = Math.floor(Date.parse(neededBy) / MINUTE);
  const remaining = deadline - Math.floor(now.getTime() / MINUTE);
  const normalized = { ...request, neededBy: new Date(deadline * MINUTE).toISOString() };
  const result: BankRanking = {
    ranked: [],
    late: [],
    excluded: [],
    recommendation: null,
    uncovered: units,
  };
  const empty: Plan = {
    legs: [],
    counts: donorsFor(recipient).map(() => 0),
    stale: 0,
    expiries: [],
    travelMinutes: 0,
  };
  const candidates = [];
  for (const stock of snapshots(offers, result.excluded)) {
    const { bankId, bankName, travelMinutes } = stock[0]!;
    const { ranked: rows, excluded } = rankOffers(normalized, stock, now);
    result.excluded.push(...excluded);
    if (travelMinutes > remaining) {
      const minutesLate = travelMinutes - remaining;
      result.late.push({
        bankId,
        bankName,
        travelMinutes,
        minutesLate,
        offers: stock,
        reason: `Travel takes ${travelMinutes} min. Arrival would be ${minutesLate} min late.`,
      });
      continue;
    }
    if (!rows.length) continue;
    const part = leg(rows, units);
    candidates.push({ part, rows, plan: extend(empty, part, rows) });
  }
  candidates.sort(
    (a, b) =>
      Number(b.part.units === units) - Number(a.part.units === units) || compare(a.plan, b.plan),
  );
  result.ranked = candidates.map(({ part, rows }) => ({
    ...part,
    rows,
    reason: reasonFor(part, units),
  }));
  const first = candidates[0];
  if (first?.part.units === units) {
    result.recommendation = {
      kind: "single",
      legs: [first.part],
      travelMinutes: first.part.travelMinutes,
      reason: reasonFor(first.part, units),
    };
    result.uncovered = 0;
    return result;
  }

  // Process banks in travel order. A subsequent leg sets the last arrival,
  // so partial plans of equal size can be compared without travel. Score
  // complete plans with travel before discarding any partial alternative.
  candidates.sort(
    (a, b) =>
      a.part.travelMinutes - b.part.travelMinutes || textOrder(a.part.bankId, b.part.bankId),
  );
  const partial = new Map<number, Plan>([[0, empty]]);
  let best: Plan | undefined;
  for (const { part, rows } of candidates) {
    for (const [filled, base] of [...partial]) {
      for (let n = 1; n <= Math.min(units - filled, part.units); n++) {
        const total = filled + n;
        const next = extend(base, leg(rows, n), rows);
        result.uncovered = Math.min(result.uncovered, units - total);
        if (total === units) {
          if (!best || compare(next, best) < 0) best = next;
        } else {
          const old = partial.get(total);
          if (!old || compare(next, old, false) < 0) partial.set(total, next);
        }
      }
    }
  }
  if (best)
    result.recommendation = {
      kind: "split",
      legs: best.legs,
      travelMinutes: best.travelMinutes,
      reason:
        best.legs.map((l) => `${l.bankName} can supply ${quantities(l.lines)}`).join(" and ") + ".",
    };
  return result;
}
