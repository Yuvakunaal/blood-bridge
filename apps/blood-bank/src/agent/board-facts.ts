import { BANK } from "../sites.js";
import { formatGroup, stockLevel } from "@bb/blood-rules";
import { STATUSES } from "@bb/ui";
import type { ApiHold, ApiStockRow } from "../bank/api.js";

// Use the bank's calendar even when a visiting browser is in another time zone.
const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const day = (date: Date) => calendar.format(date);
export const local = (iso: string | null) =>
  iso ? day(new Date(iso)) + " " + clock.format(new Date(iso)) : null;
export function period(when: unknown, now = new Date()) {
  return when === "today"
    ? day(now)
    : when === "yesterday"
      ? day(new Date(now.getTime() - 86400000))
      : undefined;
}
/** D1 records one earliest expiry per group. No batch quantities are recorded. */
export function expiryDays(expiry: string, now: Date) {
  return (Date.parse(expiry) - Date.parse(day(now))) / 86400000;
}
export function weekExpiries(
  rows: Pick<ApiStockRow, "units" | "group" | "earliestExpiry">[],
  now: Date,
) {
  return rows
    .flatMap((r) => {
      if (!r.earliestExpiry || !r.units) return [];
      const days = expiryDays(r.earliestExpiry, now);
      return days >= 0 && days <= 7
        ? [{ group: formatGroup(r.group), earliestExpiry: r.earliestExpiry }]
        : [];
    })
    .sort((a, b) => a.earliestExpiry.localeCompare(b.earliestExpiry));
}
export function stockFacts(stock: ApiStockRow[], readAt: string, requested?: number) {
  const now = new Date(readAt);
  const rows = stock.map(({ group, units, held, earliestExpiry, updatedAt, editedAt }) => {
    const free = Math.max(0, units - held);
    return {
      group: formatGroup(group),
      units,
      held,
      free,
      status: STATUSES[stockLevel(units)].label,
      earliestExpiry,
      daysToExpiry: earliestExpiry ? expiryDays(earliestExpiry, now) : null,
      updatedAt: local(updatedAt),
      editedAt: local(editedAt),
      ...(requested === undefined
        ? {}
        : {
            requested,
            enough: free >= requested,
            shortBy: Math.max(0, requested - free),
            freeAfter: Math.max(0, free - requested),
          }),
    };
  });
  const counts = rows.map((r) => r.units);
  const groups = (count: number) => rows.filter((r) => r.units === count).map((r) => r.group);
  const first = rows
    .flatMap((r) => (r.earliestExpiry && r.units ? [r.earliestExpiry] : []))
    .sort()[0];
  return {
    ok: true as const,
    readAt: local(readAt),
    totalUnits: counts.reduce((a, b) => a + b, 0),
    totalFree: rows.reduce((a, b) => a + b.free, 0),
    lowOrEmpty: rows.filter((r) => stockLevel(r.units) !== "available").map((r) => r.group),
    weekExpiries: weekExpiries(stock, now),
    batchCountsAvailable: false,
    expiryWithinTwoDays: rows
      .filter((r) => r.daysToExpiry !== null && r.daysToExpiry <= 2)
      .map((r) => r.group),
    most: groups(Math.max(...counts)),
    least: groups(Math.min(...counts)),
    firstExpiry: rows.filter((r) => r.earliestExpiry === first).map((r) => r.group),
    rows,
  };
}

export function holdFacts(h: ApiHold) {
  return {
    requestingDesk: h.requestingDesk ?? null,
    reference: h.reference,
    requestRef: h.requestRef,
    group: formatGroup(h.group),
    units: h.units,
    status: h.status,
    placed: local(h.createdAt),
    neededBy: local(h.neededBy),
    decided: local(h.decidedAt),
  };
}
export function holdReport(all: ApiHold[], args: Record<string, unknown>, now = new Date()) {
  const date = period(args.day, now);
  const today = day(now);
  // A hold placed yesterday can be decided today. Pending spans all days.
  const decisionsToday = (status: "approved" | "rejected") =>
    all
      .filter((h) => h.status === status && local(h.decidedAt)?.startsWith(today))
      .map((h) => h.reference);
  const latestRequest = all.reduce<ApiHold | undefined>(
    (latest, h) => (!latest || Date.parse(h.createdAt) > Date.parse(latest.createdAt) ? h : latest),
    undefined,
  );
  const selected = all.filter(
    (h) =>
      (args.event !== "decision" || h.status === "approved" || h.status === "rejected") &&
      (!args.group || h.group === String(args.group).toUpperCase().replace("−", "-")) &&
      (!args.status || args.status === h.status) &&
      (!date || local(args.event === "decision" ? h.decidedAt : h.createdAt)?.startsWith(date)),
  );
  const decisions = selected
    .filter((h) => h.status === "approved" || h.status === "rejected")
    .sort((a, b) => b.decidedAt!.localeCompare(a.decidedAt!));
  const placed = selected.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const holds = (args.event === "decision" ? decisions : placed).map(holdFacts);
  return {
    ok: true as const,
    today,
    shift: {
      waiting: all.filter((h) => h.status === "pending").length,
      approved: decisionsToday("approved"),
      rejected: decisionsToday("rejected"),
    },
    latestRequest: latestRequest ? holdFacts(latestRequest) : null,
    attribution: `Give requestingDesk when recorded. Holds record the request reference, not the hospital. Staff decisions are made at ${BANK.shortName}. No individual decision maker is recorded. Never infer identity from a reference.`,
    count: holds.length,
    unitsOnMatchingHolds: holds.reduce((sum, h) => sum + h.units, 0),
    pending: holds.filter((h) => h.status === "pending").length,
    approved: holds.filter((h) => h.status === "approved").length,
    rejected: holds.filter((h) => h.status === "rejected").length,
    decisions: decisions.length,
    latestDecision: decisions[0] ? holdFacts(decisions[0]) : null,
    latestPlaced: placed[0] ? holdFacts(placed[0]) : null,
    holds,
  };
}

/** A projection never changes the stock or makes the staff decision. */
export function approvalFacts(row: ApiStockRow, hold: ApiHold, readAt: string) {
  const left = row.units - hold.units;
  const otherPending = Math.max(0, row.held - hold.units);
  const expiry = row.earliestExpiry;
  return {
    ok: true as const,
    hold: holdFacts(hold),
    inStock: row.units,
    otherPending,
    statusBefore: STATUSES[stockLevel(row.units)].label,
    earliestExpiry: expiry,
    checkExpiry: expiry !== null && expiry <= day(new Date(hold.neededBy)),
    minutesUntilNeeded: Math.floor((Date.parse(hold.neededBy) - Date.parse(readAt)) / 60000),
    sufficient: left >= 0,
    shortBy: Math.max(0, -left),
    otherHoldsAtRisk: otherPending > 0 && left < otherPending,
    after: left >= 0 ? left : null,
    statusAfter: left >= 0 ? STATUSES[stockLevel(left)].label : null,
  };
}
