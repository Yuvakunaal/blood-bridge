import { atLocalTime } from "./request-checks.js";

/*
 * The needed-by time as the coordinator said it, read by code: "6 AM today",
 * "tonight 10 pm", "tomorrow noon", "kal subah 9 baje", "in 30 minutes", "stat". The
 * model's own date arithmetic is never used for these: it moves a past "6 AM today" to
 * tomorrow, or keeps the old time for "make it tonight 10 pm". A time in the past is read
 * as said ("yesterday 5 pm") and the checks refuse it. What this cannot read with
 * certainty ("at 9" with no AM or PM, "tomorrow" with no hour) is asked, never guessed.
 */

/** Words that mean "as soon as possible", with no clock time. */
const NOW_WORDS =
  /\b(?:stat|asap|a\.s\.a\.p\.?|now|immediately|immediate|right away|at once|turant|abhi)\b/i;

/** Weekdays and dates: "Sunday", "20 Dec", "20/12", "2026-12-20", "next week". */
const OTHER_DAY =
  /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\bnext (?:week|month)\b/i;

/** "Aadhe ghante", "dedh ghante": Hinglish numbers in a span from now. */
const HINGLISH_NUMBERS: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  char: 4,
  paanch: 5,
  aadha: 0.5,
  aadhe: 0.5,
  adha: 0.5,
  adhe: 0.5,
  dedh: 1.5,
  dhai: 2.5,
  dhaai: 2.5,
};

/**
 * Words for a time already gone, and spans the older patterns miss: "yesterday", "last
 * night", "3 hours ago", "beeta kal", "2 ghante pehle", "in 2 hours 30 minutes", "in a
 * couple of hours", "in 2 days", "1730 hrs".
 */
const NUM = String.raw`\d+(?:\.\d+)?|an?|one|two|three|four|five|six|half an?|(?:a )?couple(?: of)?|ek|do|teen|chaar|char|paanch|aadh[ae]|adh[ae]|dedh|dhaa?i`;
const SPAN_UNIT = String.raw`hours?|hrs?|h|min(?:ute)?s?|days?|din|ghant(?:e|a|on)|gant[ea]|minat`;
const EXTRA_TOKEN = new RegExp(
  [
    String.raw`\b(?:day before yesterday|yesterday|last night|this (?:morning|afternoon|evening)|(?:bee?ta|gaya|pichh?l[ae]) kal|kal (?:raat |shaam |subah )?(?:beet|guzar) ?(?:gaya|gayi))\b`,
    String.raw`\b(?:${NUM})\s*(?:${SPAN_UNIT})\s*(?:ago|back|pehle)\b`,
    String.raw`\b(?:\d+(?:\.\d+)?|one|two|three|four|five|six|half an?)\s*(?:hours?|hrs?|min(?:ute)?s?)\b(?!\s*(?:old|away|ago|back))`,
    String.raw`\b(?:in|within)\s+(?:${NUM})\s*(?:and a half\s*)?(?:${SPAN_UNIT})(?:\s+and a half\b)?(?:\s*(?:and\s*)?\d+\s*min(?:ute)?s?)?`,
    String.raw`\b(?:${NUM})\s*(?:hours?|hrs?|ghante|ghanta)\s*(?:and\s*|aur\s*)?\d+\s*(?:min(?:ute)?s?|minat)\b(?:\s+(?:mein|me|ke andar))?`,
    String.raw`\b(?:[01]\d|2[0-3])[0-5]\d\s*(?:hrs|hours|h)\b`,
    String.raw`\bnext\s+(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b`,
  ].join("|"),
  "gi",
);

/** Hindi script to the Hinglish words the readers know: "कल सुबह 9 बजे" is "kal subah 9 baje". */
const DEVANAGARI: [RegExp, string][] = [
  [/घंटे|घंटा|घंटों|घण्टे|घण्टा/g, "ghante"],
  [/मिनट|मिनिट/g, "minute"],
  [/बजे/g, "baje"],
  [/परसों/g, "parso"],
  [/कल/g, "kal"],
  [/आज/g, "aaj"],
  [/सुबह/g, "subah"],
  [/शाम/g, "shaam"],
  [/रात/g, "raat"],
  [/दोपहर/g, "dopahar"],
  [/अभी/g, "abhi"],
  [/तुरंत|तुरन्त/g, "turant"],
  [/बीता|बीते/g, "beeta"],
  [/पहले/g, "pehle"],
  [/के अंदर|के अन्दर/g, "ke andar"],
  [/में/g, "mein"],
  [/यूनिट/g, "unit"],
  [/शून्य/g, "zero"],
  [/एक/g, "ek"],
  [/दो/g, "do"],
  [/तीन/g, "teen"],
  [/चार/g, "chaar"],
  [/पांच|पाँच/g, "paanch"],
];
const HOURS = [
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
const HOUR_WORD = HOURS.join("|");
/** Spelled-out clock times in digits: "by eleven tonight", "half past five", "9 in the morning". */
function clockWords(message: string): string {
  const n = (word: string) => HOURS.indexOf(word.toLowerCase()) + 1 || Number(word);
  return message
    .replace(
      new RegExp(String.raw`\bhalf past (${HOUR_WORD}|\d{1,2})\b`, "gi"),
      (_, h: string) => `${n(h)}:30`,
    )
    .replace(
      new RegExp(String.raw`\bquarter past (${HOUR_WORD}|\d{1,2})\b`, "gi"),
      (_, h: string) => `${n(h)}:15`,
    )
    .replace(
      new RegExp(String.raw`\bquarter to (${HOUR_WORD}|\d{1,2})\b`, "gi"),
      (_, h: string) => `${n(h) === 1 ? 12 : n(h) - 1}:45`,
    )
    .replace(
      new RegExp(
        String.raw`\b(by|at|before|around|till|until)\s+(${HOUR_WORD})\b(?!\s*(?:units?|bags?|packs?|pints?|hours?|hrs?|min|days?))`,
        "gi",
      ),
      (_, by: string, h: string) => `${by} ${n(h)}`,
    )
    .replace(
      new RegExp(
        String.raw`\b(${HOUR_WORD})(?=\s*(?:o'?clock|am\b|pm\b|tonight|tomorrow|today|in the (?:morning|afternoon|evening)|at night))`,
        "gi",
      ),
      (h) => String(n(h)),
    )
    .replace(/(\d)\s*o'?clock\b/gi, "$1")
    .replace(/(\d) in the morning\b/gi, "$1 am")
    .replace(/(\d) (?:in the (?:afternoon|evening)|at night)\b/gi, "$1 pm");
}

export function readable(message: string): string {
  let out = message.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  if (!/[\u0900-\u097f]/.test(out)) return clockWords(out);
  for (const [hindi, latin] of DEVANAGARI) out = out.replace(hindi, ` ${latin} `);
  return out.replace(/\s+/g, " ").trim();
}

/** One time word or clock time, in English or Hinglish. */
const TOKEN =
  /\b(?:\d+(?:\.\d+)?|ek|do|teen|chaar|char|paanch|aadha|aadhe|adha|adhe|dedh|dhai|dhaai)\s*(?:ghante|ghanta|ghanton|gante|ganta|minute|minutes|minat|mins?)\b(?:\s+(?:ke andar|ke bhitar|mein|me|main|andar|tak))?|\b(?:today|tonight|tonite)\s+(?:at\s+)?\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\b(?!\s*(?:units?|bags?|packs?))|\b(?:today|tonight|tonite|tomorrow|tmrw|tmr|kal|aaj|parso|subah|shaam|sham|raat|dopahar|noon|midday|midnight|morning|afternoon|evening|night|stat|asap|now|immediately|right away)\b|\b(?:in|within)\s+(?:\d+(?:\.\d+)?|an?|one|half an?)\s*(?:min(?:ute)?s?|h(?:ou)?rs?|h)\b|\b\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.?|p\.m\.?|baje)|\b\d{1,2}[:.]\d{2}\b|\b(?:at|by|before|around|till|until)\s+\d{1,2}(?:[:.]\d{2})?(?:\s*(?:am|pm|a\.m\.?|p\.m\.?|baje)(?![a-z]))?(?![\d:])|\b\d{1,2}(?=\s+(?:today|tonight|tonite|tomorrow|tmrw|kal|aaj|subah|shaam|raat|morning|evening|night)\b)/gi;

/**
 * The part of a message that gives the time, from its first time word to its last:
 * "1 unit O- by 6 AM today" gives "6 AM today". Undefined when it names no time.
 */
export function timeText(message: string): string | undefined {
  const found = [
    ...message.matchAll(TOKEN),
    ...message.matchAll(EXTRA_TOKEN),
    ...message.matchAll(new RegExp(OTHER_DAY.source, "gi")),
  ].sort((a, b) => a.index - b.index);
  if (!found.length) return;
  const first = found[0]!;
  const last = found.reduce((a, b) => (b.index + b[0].length > a.index + a[0].length ? b : a));
  const text = message
    .slice(first.index, last.index + last[0].length)
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 60);
}

/**
 * now: "stat", "ASAP". at: the instant said, in the past or not (rolled: no day was named
 * and that time today had passed, so this is tomorrow's: asked, never saved as it is).
 * day: a day with no certain hour ("tomorrow", "Sunday at 9"), as that day's noon: the
 * hour is asked.
 */
export type SpokenTime = { now: true } | { at: Date; rolled?: true } | { day: Date };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function amount(word: string): number {
  const w = word.trim();
  if (/^half/.test(w)) return 0.5;
  if (/couple/.test(w)) return 2;
  if (/^(?:an?|one)$/.test(w)) return 1;
  const words = ["one", "two", "three", "four", "five", "six"];
  return words.includes(w) ? words.indexOf(w) + 1 : (HINGLISH_NUMBERS[w] ?? Number(w));
}

/** Minutes in a span such as "2 hours 30 minutes" or "an hour and a half", else undefined. */
function spanMinutes(t: string): number | undefined {
  const m = new RegExp(
    String.raw`\b(${NUM})\s*(and a half\s*)?(hours?|hrs?|h|min(?:ute)?s?|ghant(?:e|a|on)|gant[ea]|minat)\b(\s+and a half\b)?(?:\s*(?:and\s*|aur\s*)?(\d+)\s*(?:min(?:ute)?s?|minat)\b)?`,
  ).exec(t);
  if (!m) return undefined;
  const n = amount(m[1]!) + (m[2] || m[4] ? 0.5 : 0);
  return /^min/.test(m[3]!) ? n : n * 60 + Number(m[5] ?? 0);
}

/** Year, month and day in the desk's zone. */
function dateIn(at: Date, timeZone?: string) {
  const p = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(at);
  const [y, m, d] = p.split("-").map(Number);
  return { y: y!, m: m!, d: d! };
}

/** Noon on a calendar date in the desk's zone, or undefined for a date that doesn't exist. */
function noonOf(y: number, m: number, d: number, timeZone?: string): Date | undefined {
  const utc = new Date(Date.UTC(y, m - 1, d, 12));
  if (utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) return undefined;
  for (const shift of [0, -DAY, DAY]) {
    const noon = atLocalTime(new Date(utc.getTime() + shift), 12, 0, timeZone);
    const got = dateIn(noon, timeZone);
    if (got.y === y && got.m === m && got.d === d) return noon;
  }
  return undefined;
}

/**
 * The day a weekday or date names, as its noon. A weekday is the next one to come, today
 * included. A date with no year is this year's, or next year's when this year's is more
 * than six months gone. null: a day is named but not certain ("next Friday").
 */
function namedDay(t: string, now: Date, timeZone?: string): Date | null | undefined {
  if (!OTHER_DAY.test(t)) return undefined;
  if (/\bnext\b/.test(t)) return null;
  const today = dateIn(now, timeZone);
  const noon = noonOf(today.y, today.m, today.d, timeZone)!;
  const dated = (d: number, m: number, year?: number) => {
    if (m < 1 || m > 12) return null;
    const y = year === undefined ? today.y : year < 100 ? 2000 + year : year;
    const at = noonOf(y, m, d, timeZone);
    if (!at) return null;
    return year === undefined && noon.getTime() - at.getTime() > 183 * DAY
      ? (noonOf(y + 1, m, d, timeZone) ?? null)
      : at;
  };
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (iso) return dated(Number(iso[3]), Number(iso[2]), Number(iso[1]));
  const month = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;
  const dm = new RegExp(
    String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${month}(?:,?\s+(\d{4}))?`,
  ).exec(t);
  if (dm)
    return dated(Number(dm[1]), MONTHS.indexOf(dm[2]!) + 1, dm[3] ? Number(dm[3]) : undefined);
  const md = new RegExp(
    String.raw`\b${month}\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:am|pm|:|units?))(?:,?\s+(\d{4}))?`,
  ).exec(t);
  if (md)
    return dated(Number(md[2]), MONTHS.indexOf(md[1]!) + 1, md[3] ? Number(md[3]) : undefined);
  const slash = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(t);
  // Day first, as written in India; "12/25" can only be month first.
  if (slash) {
    const [a, b] = [Number(slash[1]), Number(slash[2])];
    const year = slash[3] ? Number(slash[3]) : undefined;
    return b > 12 ? dated(b, a, year) : dated(a, b, year);
  }
  const name = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/.exec(t)?.[1];
  if (!name) return null;
  const ahead = (WEEKDAYS.indexOf(name) - noon.getUTCDay() + 7) % 7;
  // noon's UTC weekday is the local one for zones within 12 hours of UTC.
  return new Date(noon.getTime() + ahead * DAY);
}

/**
 * The instant a time phrase names, or { now: true } for "stat", "ASAP" and "now".
 * anchor: the request's needed-by, when only the time is being changed: a phrase with
 * no day keeps that day. Undefined when the phrase is not certain.
 */
export function resolveSpokenTime(
  text: string,
  now: Date,
  timeZone?: string,
  anchor?: string,
): SpokenTime | undefined {
  const t = text.toLowerCase().replace(/\s+/g, " ");
  const minuteNow = Math.floor(now.getTime() / 60_000) * 60_000;
  const midday = () => atLocalTime(now, 12, 0, timeZone).getTime();

  // Days ahead or gone: "in 2 days", "3 days ago". The hour, if any, is read below.
  const days = new RegExp(String.raw`\b(${NUM})\s*(?:days?|din)\b\s*(ago|back|pehle)?`).exec(t);
  // Exactly on the clock: "within 1 hour" at 13:49 is 14:49, never rounded down.
  const military = /\b([01]\d|2[0-3])([0-5]\d)\s*(?:hrs|hours|h)\b/.exec(t);
  const minutes = days || military ? undefined : spanMinutes(t);
  if (minutes !== undefined && !/\d\s*(?:am|pm|baje)\b/.test(t)) {
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    const gone = /\b(?:ago|back|pehle)\b/.test(t);
    return { at: new Date(minuteNow + (gone ? -1 : 1) * minutes * 60_000) };
  }

  const named = namedDay(t, now, timeZone);
  if (named === null) return;
  let day: Date | undefined = named;
  if (!day) {
    const offset = days
      ? amount(days[1]!) * (days[2] ? -1 : 1)
      : /\bday before yesterday\b/.test(t)
        ? -2
        : /\b(?:yesterday|last night|(?:bee?ta|gaya|pichh?l[ae]) kal)\b|\bkal\b.*\b(?:beet|guzar)/.test(
              t,
            )
          ? -1
          : /\b(?:day after tomorrow|parso)\b/.test(t)
            ? 2
            : /\b(?:tomorrow|tmrw|tmr|kal)\b/.test(t)
              ? 1
              : /\b(?:today|tonight|tonite|aaj|this (?:morning|afternoon|evening))\b/.test(t)
                ? 0
                : undefined;
    if (offset !== undefined) {
      if (!Number.isInteger(offset)) return;
      day = new Date(midday() + offset * DAY);
    }
  }

  // The clock time, with the date's own numbers out of the way.
  const c = (
    named ? t.replace(new RegExp(OTHER_DAY.source, "gi"), " ").replace(/\b20\d\d\b/, " ") : t
  )
    .replace(/\b(?:bed|ward|room|age|hb|version|v)\s*\d+/g, "")
    .replace(days?.[0] ?? "\0", " ");
  const night = /\b(?:tonight|tonite|night|raat)\b/.test(c);
  const saysPm = /\d\s*(?:pm|p\.m\.?)(?![a-z])/.test(c);
  const saysAm = /\d\s*(?:am|a\.m\.?)(?![a-z])/.test(c);
  const pm =
    saysPm || (!saysAm && (night || /\b(?:evening|shaam|sham|afternoon|dopahar)\b/.test(c)));
  const am = saysAm || (!saysPm && /\b(?:morning|subah)\b/.test(c));

  let hour: number | undefined;
  let minute = 0;
  /** Small hours of the night belong to the next calendar day: "tonight 12 am", "raat 2 baje". */
  let nextDay = false;
  if (/\bmidnight\b/.test(c)) {
    // "Midnight tomorrow" can be either end of that day.
    if (day && !/\b(?:today|tonight|tonite|aaj)\b/.test(t)) return { day };
    hour = 0;
    nextDay = true;
    day ??= new Date(midday());
  } else if (/\b(?:noon|midday)\b/.test(c)) hour = 12;
  else {
    const clock =
      /\b(\d{1,2})(?!\d)(?:[:.](\d{2}))?\s*(?:am|pm|a\.m\.?|p\.m\.?|baje|o'?clock)?(?!\s*(?:units?|u\b|bags?|packs?|pints?|hours?|hrs?|h\b|mins?\b|minutes?|days?|%))/.exec(
        c,
      );
    if (military) {
      hour = Number(military[1]);
      minute = Number(military[2]);
    } else if (clock) {
      const raw = clock[1]!;
      const h = Number(raw);
      minute = Number(clock[2] ?? 0);
      if (h > 23 || minute > 59) return;
      if (am && !pm) {
        hour = h === 12 ? 0 : h;
        nextDay = night && hour < 6;
      } else if (pm && !am) {
        if (night && !saysPm && (h === 12 || h < 5)) {
          hour = h % 12;
          nextDay = true;
        } else hour = h >= 12 ? h : h + 12;
      } else if (h > 12 || (raw.length === 2 && raw.startsWith("0")) || h === 0) hour = h;
      else return day ? { day } : undefined; // "at 9": asked, not guessed.
    }
  }

  if (hour === undefined) {
    // No clock time: "stat", "ASAP", "now" mean as soon as possible.
    if (NOW_WORDS.test(t)) return { now: true };
    return day ? { day } : undefined;
  }

  if (day) {
    // "Tonight 2 am" is tomorrow's small hours; said of another night it could be either.
    if (nextDay && day.getTime() !== midday()) return { day };
    const on = nextDay ? new Date(day.getTime() + DAY) : day;
    return { at: atLocalTime(on, hour, minute, timeZone) };
  }
  const today = atLocalTime(now, hour, minute, timeZone);
  if (anchor) {
    const at = atLocalTime(new Date(anchor), hour, minute, timeZone);
    if (at.getTime() !== today.getTime()) return { at };
  }
  // No day named: the next time that clock time comes round.
  if (today.getTime() > now.getTime()) return { at: today };
  return { at: atLocalTime(new Date(now.getTime() + DAY), hour, minute, timeZone), rolled: true };
}

/**
 * Whether a message says how urgent it is, in any of the ways coordinators do. "Jaldi",
 * "fast" and "quickly" say only that it is wanted soon, so they set no urgency.
 */
export function namesUrgency(message: string): boolean {
  return /\b(?:urg\w*|emerg\w*|routine|elective|planned|stat|asap|critical|life[- ]?threatening|immediate(?:ly)?|now|right away|non[- ]?urgent|priority|turant|abhi)\b/i.test(
    message,
  );
}

/**
 * Whether a message asks for Emergency: it says "emergency", or that it is needed now
 * ("stat", "ASAP", "now"), which marks Emergency in code.
 */
export function namesEmergency(message: string): boolean {
  return /\bemerg\w*/i.test(message) || NOW_WORDS.test(message);
}
