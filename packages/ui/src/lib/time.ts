/*
 * Times as staff read them: "4 min ago", "in 1 h 20 min", "18 Dec 2026, 14:30".
 * Times show in the browser's own time zone.
 */

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const CLOCK = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const CLOCK_SECONDS = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function toDate(value: string | Date): Date {
  return typeof value === "string" ? new Date(value) : value;
}

/** "18 Dec 2026". A date-only value ("2026-12-27") is shown as that calendar day. */
export function formatDate(value: string | Date): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    return DATE.format(new Date(y, m - 1, d));
  }
  return DATE.format(toDate(value));
}

/** "14:30", or "14:30:07" with seconds. */
export function formatClock(value: string | Date, seconds = false): string {
  return (seconds ? CLOCK_SECONDS : CLOCK).format(toDate(value));
}

/** "18 Dec 2026, 14:30". */
export function formatDateTime(value: string | Date): string {
  return `${formatDate(toDate(value))}, ${formatClock(value)}`;
}

/** "45 min", "1 h 20 min", "3 days". */
export function formatDuration(minutes: number): string {
  const m = Math.round(Math.abs(minutes));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h} h ${rest} min` : `${h} h`;
  }
  return `${Math.round(m / (24 * 60))} days`;
}

/** "just now", "4 min ago", "in 1 h 20 min". */
export function formatRelative(value: string | Date, now: Date): string {
  const minutes = (toDate(value).getTime() - now.getTime()) / 60_000;
  if (Math.abs(minutes) < 1) return "just now";
  const span = formatDuration(minutes);
  return minutes < 0 ? `${span} ago` : `in ${span}`;
}

/** Whole days from today to a date-only expiry, in the browser's time zone. */
export function daysUntil(date: string, now: Date): number {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number) as [number, number, number];
  const target = new Date(y, m - 1, d).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86_400_000);
}
