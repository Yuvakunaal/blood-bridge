import { donorsFor, preferenceIndex } from "./compatibility.js";
import { formatGroup, isBloodGroup, withArticle, type BloodGroup } from "./groups.js";

/** Stock older than this gets a "may be out of date" warning (section 12.2). */
export const STALE_AFTER_MINUTES = 60;

/** One bank's stock of one donor group, as recorded on the results board. */
export interface Offer {
  bankId: string;
  bankName: string;
  group: BloodGroup;
  unitsAvailable: number;
  /** Expiry of the soonest-expiring unit: ISO date ("2026-12-21") or date-time. */
  earliestExpiry: string;
  travelMinutes: number;
  /** When the bank last updated this stock, ISO date-time. */
  updatedAt: string;
}

export interface RankRequest {
  recipient: BloodGroup;
  units: number;
  /** ISO date-time. */
  neededBy: string;
}

export type RankRule = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface RankedOffer {
  rank: number;
  offer: Offer;
  exactMatch: boolean;
  /** 0 for the patient's own group, then the substitute order of section 10.1. */
  preference: number;
  coversAll: boolean;
  minutesSinceUpdate: number;
  stale: boolean;
  /** Plain facts about this offer, for the board and the agent. */
  reasons: string[];
  /** Why this offer ranks above the next one. Null for the last offer. */
  aboveNext: { rule: RankRule; text: string } | null;
}

export type ExclusionCode = "incompatible" | "expires_before_needed" | "no_units" | "malformed";

export interface ExcludedOffer {
  offer: Offer;
  code: ExclusionCode;
  reason: string;
}

export interface RankResult {
  ranked: RankedOffer[];
  excluded: ExcludedOffer[];
}

const ISO_DATE =
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/;

/**
 * Rank offers by code, never by the model (docs/blood_bridge.md, section 10.3):
 *
 * 1. Exact group match before any substitute.
 * 2. Among substitutes, the order of the compatibility table.
 * 3. A bank that can supply all requested units before one that can supply only part.
 * 4. Fresh stock before stock that may be out of date (updated more than
 *    STALE_AFTER_MINUTES ago). It never outranks rules 1 to 3.
 * 5. Shorter travel time.
 * 6. Units that expire sooner first, as long as they are still valid when needed.
 * 7. More recently updated stock before older stock.
 *
 * Offers of an incompatible group, offers whose earliest unit expires by the needed-by
 * time, and malformed offers are excluded with a reason. Equal offers keep a stable order
 * by bank name, then bank id (rule 8, a tie-break only), so input order never matters.
 */
export function rankOffers(request: RankRequest, offers: readonly Offer[], now: Date): RankResult {
  const neededBy = Date.parse(request.neededBy);
  const excluded: ExcludedOffer[] = [];
  const kept: Omit<RankedOffer, "rank" | "aboveNext">[] = [];

  for (const offer of offers) {
    const malformed = malformedReason(offer);
    if (malformed) {
      excluded.push({ offer, code: "malformed", reason: malformed });
      continue;
    }
    const preference = preferenceIndex(request.recipient, offer.group);
    if (preference < 0) {
      excluded.push({
        offer,
        code: "incompatible",
        reason: `${formatGroup(offer.group)} red cells cannot be given to ${withArticle(request.recipient)} patient.`,
      });
      continue;
    }
    if (offer.unitsAvailable === 0) {
      excluded.push({
        offer,
        code: "no_units",
        reason: `No ${formatGroup(offer.group)} units available.`,
      });
      continue;
    }
    if (Date.parse(offer.earliestExpiry) <= neededBy) {
      excluded.push({
        offer,
        code: "expires_before_needed",
        reason: `The earliest ${formatGroup(offer.group)} unit expires (${offer.earliestExpiry}) before it is needed.`,
      });
      continue;
    }
    const minutesSinceUpdate = Math.max(
      0,
      Math.floor((now.getTime() - Date.parse(offer.updatedAt)) / 60_000),
    );
    const coversAll = offer.unitsAvailable >= request.units;
    const stale = minutesSinceUpdate > STALE_AFTER_MINUTES;
    kept.push({
      offer,
      exactMatch: preference === 0,
      preference,
      coversAll,
      minutesSinceUpdate,
      stale,
      reasons: describe(request, offer, preference, coversAll, minutesSinceUpdate, stale),
    });
  }

  kept.sort((a, b) => decide(a, b)?.order ?? 0);
  const ranked = kept.map((entry, index): RankedOffer => {
    const next = kept[index + 1];
    const decision = next ? decide(entry, next) : null;
    return {
      ...entry,
      rank: index + 1,
      aboveNext: decision ? { rule: decision.rule, text: decision.text(request) } : null,
    };
  });
  return { ranked, excluded };
}

type Entry = Omit<RankedOffer, "rank" | "aboveNext">;

interface Decision {
  rule: RankRule;
  /** Negative when `a` ranks first. */
  order: number;
  text: (request: RankRequest) => string;
}

/** The first rule that tells `a` and `b` apart. */
function decide(a: Entry, b: Entry): Decision | null {
  if (a.exactMatch !== b.exactMatch) {
    return {
      rule: 1,
      order: a.exactMatch ? -1 : 1,
      text: (r) => `Exact match (${formatGroup(r.recipient)}) comes before any substitute.`,
    };
  }
  if (a.preference !== b.preference) {
    const [first, second] = a.preference < b.preference ? [a, b] : [b, a];
    return {
      rule: 2,
      order: a.preference - b.preference,
      text: (r) =>
        `${formatGroup(first.offer.group)} comes before ${formatGroup(second.offer.group)} in the substitute order for ${withArticle(r.recipient)} patient.`,
    };
  }
  if (a.coversAll !== b.coversAll) {
    return {
      rule: 3,
      order: a.coversAll ? -1 : 1,
      text: (r) => `Can supply all ${r.units} units, so no split across banks is needed.`,
    };
  }
  if (a.stale !== b.stale) {
    const old = a.stale ? a : b;
    return {
      rule: 4,
      order: a.stale ? 1 : -1,
      text: () =>
        `Stock is up to date; ${old.offer.bankName} last updated ${old.minutesSinceUpdate} min ago, so its stock may be out of date.`,
    };
  }
  if (a.offer.travelMinutes !== b.offer.travelMinutes) {
    const [near, far] = order(a, b, (e) => e.offer.travelMinutes);
    return {
      rule: 5,
      order: a.offer.travelMinutes - b.offer.travelMinutes,
      text: () =>
        `Shorter travel time: ${near.offer.travelMinutes} min against ${far.offer.travelMinutes} min.`,
    };
  }
  const expiryA = Date.parse(a.offer.earliestExpiry);
  const expiryB = Date.parse(b.offer.earliestExpiry);
  if (expiryA !== expiryB) {
    const [sooner] = order(a, b, (e) => Date.parse(e.offer.earliestExpiry));
    return {
      rule: 6,
      order: expiryA - expiryB,
      text: () =>
        `Expires sooner (${sooner.offer.earliestExpiry}) and is still valid when needed, so it is used before it is wasted.`,
    };
  }
  if (a.minutesSinceUpdate !== b.minutesSinceUpdate) {
    const [fresh, old] = order(a, b, (e) => e.minutesSinceUpdate);
    return {
      rule: 7,
      order: a.minutesSinceUpdate - b.minutesSinceUpdate,
      text: () =>
        `Stock updated more recently: ${fresh.minutesSinceUpdate} min ago against ${old.minutesSinceUpdate} min ago.`,
    };
  }
  const byName =
    compareText(a.offer.bankName, b.offer.bankName) ||
    compareText(a.offer.bankId, b.offer.bankId) ||
    b.offer.unitsAvailable - a.offer.unitsAvailable ||
    compareText(a.offer.updatedAt, b.offer.updatedAt);
  if (byName !== 0) {
    return { rule: 8, order: byName, text: () => "Equal on every rule; listed by bank name." };
  }
  return null;
}

/** Code-point order, the same in every locale. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function order(a: Entry, b: Entry, key: (e: Entry) => number): [Entry, Entry] {
  return key(a) <= key(b) ? [a, b] : [b, a];
}

function describe(
  request: RankRequest,
  offer: Offer,
  preference: number,
  coversAll: boolean,
  minutesSinceUpdate: number,
  stale: boolean,
): string[] {
  const group = formatGroup(offer.group);
  const substitutes = donorsFor(request.recipient).length - 1;
  const reasons = [
    preference === 0
      ? `Exact group match (${group}).`
      : `Substitute ${group}: choice ${preference} of ${substitutes} for ${withArticle(request.recipient)} patient.`,
    coversAll
      ? `Can supply all ${request.units} ${request.units === 1 ? "unit" : "units"} (${offer.unitsAvailable} available).`
      : `Can supply ${offer.unitsAvailable} of ${request.units} units.`,
    `${offer.travelMinutes} min away.`,
    `Earliest expiry ${offer.earliestExpiry}.`,
    `Stock updated ${minutesSinceUpdate} min ago.`,
  ];
  if (stale) {
    reasons.push("Stock may be out of date.");
  }
  return reasons;
}

export function malformedReason(offer: Offer): string | null {
  if (!offer || typeof offer !== "object") return "The offer is not an object.";
  if (typeof offer.bankId !== "string" || !offer.bankId.trim()) return "The offer has no bank id.";
  if (typeof offer.bankName !== "string" || !offer.bankName.trim())
    return "The offer has no bank name.";
  if (!isBloodGroup(offer.group)) return `"${String(offer.group)}" is not a standard blood group.`;
  if (!Number.isSafeInteger(offer.unitsAvailable) || offer.unitsAvailable < 0)
    return "The unit count is not a whole number of zero or more.";
  if (!Number.isFinite(offer.travelMinutes) || offer.travelMinutes < 0)
    return "The travel time is not a number of zero or more.";
  if (typeof offer.earliestExpiry !== "string" || !validDate(offer.earliestExpiry)) {
    return "The expiry is not a valid date.";
  }
  if (typeof offer.updatedAt !== "string" || !validDate(offer.updatedAt)) {
    return "The update time is not a valid date.";
  }
  return null;
}

// Date.parse alone normalizes impossible dates such as 30 February.
export function validDate(value: string): boolean {
  if (!ISO_DATE.test(value) || !Number.isFinite(Date.parse(value))) return false;
  const day = value.slice(0, 10);
  return new Date(day).toISOString().slice(0, 10) === day && !value.includes("T24:");
}
