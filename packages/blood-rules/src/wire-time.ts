/*
 * A needed-by time in a message one site sends another, such as the hold Blood Bridge
 * asks Northgate for. The consent card shows that message exactly as it is sent, so it
 * reads the way people read time ("today 16:43") and still carries the exact instant: the
 * date and the UTC offset, which parseWireTime turns back into an ISO time.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function local(at: Date, timeZone?: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const offset = /([+-]\d{2}:\d{2})/.exec(p.timeZoneName ?? "")?.[1] ?? "+00:00";
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    year: p.year!,
    month: Number(p.month),
    day: Number(p.day),
    time: `${p.hour}:${p.minute}`,
    offset,
  };
}

/** "today 16:43, 20 Dec 2026 (UTC+05:30)": "tomorrow" or the weekday when it isn't today. */
export function wireTime(iso: string, now: Date, timeZone?: string): string {
  const at = new Date(iso);
  const t = local(at, timeZone);
  const today = local(now, timeZone).date;
  const tomorrow = local(new Date(now.getTime() + 86_400_000), timeZone).date;
  const weekday = WEEKDAYS[new Date(`${t.date}T12:00:00Z`).getUTCDay()];
  const word = t.date === today ? "today" : t.date === tomorrow ? "tomorrow" : weekday;
  // Receipt validation compares the signed instant, including sub-minute precision.
  const seconds =
    at.getUTCSeconds() || at.getUTCMilliseconds() ? at.toISOString().slice(16, 23) : "";
  return `${word} ${t.time}${seconds}, ${t.day} ${MONTHS[t.month - 1]} ${t.year} (UTC${t.offset})`;
}

/** The ISO time in a wireTime text, or an ISO time as it is; undefined for anything else. */
export function parseWireTime(text: string): string | undefined {
  const value = text.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value))
    return Number.isNaN(Date.parse(value)) ? undefined : value;
  const m =
    /^(?:today|tomorrow|Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{2}):(\d{2})(?::(?<seconds>\d{2}\.\d{3}))?, (\d{1,2}) ([A-Z][a-z]{2}) (\d{4}) \(UTC([+-]\d{2}:\d{2})\)$/.exec(
      value,
    );
  const month = m ? MONTHS.indexOf(m[5]!) + 1 : 0;
  if (!m || !month) return undefined;
  const at = Date.parse(
    `${m[6]}-${String(month).padStart(2, "0")}-${m[4]!.padStart(2, "0")}T${m[1]}:${m[2]}:${m.groups?.seconds ?? "00"}${m[7]}`,
  );
  return Number.isNaN(at) ? undefined : new Date(at).toISOString();
}
