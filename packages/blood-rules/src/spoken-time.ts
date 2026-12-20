import { atLocalTime } from "./request-checks.js";

/*
 * The needed-by time as the coordinator said it, read by code: "6 AM today",
 * "tonight 10 pm", "tomorrow noon", "kal subah 9 baje", "in 30 minutes", "stat". The
 * model's own date arithmetic is not trusted for these: it moves a past "6 AM today" to
 * tomorrow, or keeps the old time for "make it tonight 10 pm". Anything this cannot read
 * with certainty ("at 9" with no AM or PM) is left to the model and the checks.
 */

/** Words that mean "as soon as possible", with no clock time. */
const NOW_WORDS =
  /\b(?:stat|asap|a\.s\.a\.p\.?|now|immediately|immediate|right away|at once|turant|abhi)\b/i;

/**
 * A weekday or a date ("Sunday", "20 Dec", "20/12"): left to the model, which has the
 * calendar. Code reads only today, tonight, tomorrow and spans from now.
 */
const OTHER_DAY =
  /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|\b(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b|\b\d{4}-\d{2}-\d{2}\b|\bnext (?:week|month)\b/i;

/**
 * "3 ghante mein", "2 ghante", "1 ghante ke andar", "aadhe ghante mein", "45 minute
 * mein": a span from now, in Hinglish, read the same way as "within 3 hours".
 */
const HINGLISH_SPAN =
  /\b(\d+(?:\.\d+)?|ek|do|teen|chaar|char|paanch|aadha|aadhe|adha|adhe|dedh|dhai|dhaai)\s*(ghante|ghanta|ghanton|gante|ganta|minute|minutes|minat|mins?)\b(?:\s+(?:ke andar|ke bhitar|mein|me|main|andar|tak))?/i;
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
    ...message.matchAll(new RegExp(OTHER_DAY.source, "gi")),
  ].sort((a, b) => a.index - b.index);
  if (!found.length) return;
  const first = found[0]!;
  const last = found.at(-1)!;
  const text = message
    .slice(first.index, last.index + last[0].length)
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 60);
}

/** rolled: no day was named and that time today had passed, so it is tomorrow's. */
export type SpokenTime = { now: true } | { at: Date; rolled?: true };

const HOUR = 3_600_000;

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
  if (OTHER_DAY.test(t)) return;

  const hinglish = HINGLISH_SPAN.exec(t);
  if (hinglish) {
    const word = hinglish[1]!;
    const n = HINGLISH_NUMBERS[word] ?? Number(word);
    const minutes = /^(?:minute|minat|min)/.test(hinglish[2]!) ? n : n * 60;
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    return { at: new Date(Math.floor(now.getTime() / 60_000) * 60_000 + minutes * 60_000) };
  }

  const span =
    /\b(?:in|within)\s+(\d+(?:\.\d+)?|an?|one|half an?)\s*(min(?:ute)?s?|h(?:ou)?rs?|h)\b/.exec(t);
  if (span) {
    const n = /^half/.test(span[1]!) ? 0.5 : /^(?:an?|one)$/.test(span[1]!) ? 1 : Number(span[1]);
    const minutes = /^min/.test(span[2]!) ? (span[1]!.startsWith("half") ? 30 : n) : n * 60;
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    // Exactly on the clock: "within 1 hour" at 13:49 is 14:49, never rounded down.
    return { at: new Date(Math.floor(now.getTime() / 60_000) * 60_000 + minutes * 60_000) };
  }

  let day: number | undefined;
  if (/\b(?:day after tomorrow|parso)\b/.test(t)) day = 2;
  else if (/\b(?:tomorrow|tmrw|tmr|kal)\b/.test(t)) day = 1;
  else if (/\b(?:today|tonight|tonite|aaj)\b/.test(t)) day = 0;

  const pm =
    /\d\s*(?:pm|p\.m\.?)(?![a-z])|\b(?:evening|night|tonight|tonite|shaam|sham|raat|afternoon|dopahar)\b/.test(
      t,
    );
  const am = /\d\s*(?:am|a\.m\.?)(?![a-z])|\b(?:morning|subah)\b/.test(t);

  let hour: number | undefined;
  let minute = 0;
  if (/\b(?:noon|midday)\b/.test(t)) hour = 12;
  else {
    const clock =
      /\b(\d{1,2})(?!\d)(?:[:.](\d{2}))?\s*(?:am|pm|a\.m\.?|p\.m\.?|baje|o'?clock)?(?!\s*(?:units?|u\b|bags?|packs?|pints?|hours?|hrs?|h\b|mins?\b|minutes?|days?|%))/.exec(
        t.replace(/\b(?:bed|ward|room|age|hb|version|v)\s*\d+/g, ""),
      );
    if (clock) {
      const raw = clock[1]!;
      const h = Number(raw);
      minute = Number(clock[2] ?? 0);
      if (h > 23 || minute > 59) return;
      if (am && !pm) hour = h === 12 ? 0 : h;
      else if (pm && !am) hour = h === 12 ? 12 : h < 12 ? h + 12 : h;
      else if (h > 12 || (raw.length === 2 && raw.startsWith("0")) || h === 0) hour = h;
      else return; // "at 9": morning or evening is asked, not guessed.
    }
  }

  if (hour === undefined) {
    // No clock time: "stat", "ASAP", "now" mean as soon as possible.
    return NOW_WORDS.test(t) ? { now: true } : undefined;
  }

  if (day !== undefined) {
    const base = new Date(now.getTime() + day * 24 * HOUR);
    return { at: atLocalTime(base, hour, minute, timeZone) };
  }
  if (anchor) return { at: atLocalTime(new Date(anchor), hour, minute, timeZone) };
  // No day named: the next time that clock time comes round.
  const today = atLocalTime(now, hour, minute, timeZone);
  if (today.getTime() > now.getTime()) return { at: today };
  return {
    at: atLocalTime(new Date(now.getTime() + 24 * HOUR), hour, minute, timeZone),
    rolled: true,
  };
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
