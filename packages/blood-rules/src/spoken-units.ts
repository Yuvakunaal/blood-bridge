import { timeText } from "./spoken-time.js";

/*
 * The number of units as the coordinator wrote it, read by code. The model proposes a
 * number; this checks it against the message, so "0 units" is never dropped as missing
 * and "500 units" is never cut to 10. Out-of-range numbers are returned as written: the
 * request checks ask about them.
 */

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  shunya: 0,
  sunya: 0,
  no: 0,
  one: 1,
  a: 1,
  an: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  char: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
};
const WORD = Object.keys(NUMBER_WORDS)
  .filter((w) => !["a", "an", "no"].includes(w))
  .join("|");
/** 2, 2.5 or 1,000. */
const DIGITS = String.raw`\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?`;
const UNIT = String.raw`(?:units?|u|bags?|packs?|pints?|prbcs?|red\s+cells?|bottles?)\b`;
const GROUP = String.raw`(?:ab|a|b|o)\s*(?:[+−-]|(?:pos|neg)(?:itive|ative)?\b|[+-]?ve\b)`;

const value = (text: string) => {
  const t = text.toLowerCase();
  return NUMBER_WORDS[t] ?? Number(t.replaceAll(",", ""));
};

/** "bed 4", "ward 10", "age 34", "Hb 6.2": numbers that are not amounts. */
const LABELLED =
  /\b(?:bed|ward|room|ot|age|aged|hb|version|v|case|mrn|id)\s*(?:no\.?|number|#|:)?\s*\d+(?:\.\d+)?/gi;

export type SpokenUnits =
  /** One amount, as written. It may be out of range. */
  | { units: number }
  /** Amounts code can't settle on one of: 2.5 units, or two different counts. */
  | { unclear: number[] }
  /** Numbers with no "units" beside them, or a relative change such as "one more". */
  | { numbers: number[]; relative: boolean };

/** What a message says about the number of units, or undefined when it says nothing. */
export function spokenUnits(message: string): SpokenUnits | undefined {
  const phrase = timeText(message);
  const text = (phrase ? message.replace(phrase, " ; ") : message).replace(LABELLED, " ; ");

  // "make it 3", "2 units to 3", "3 kar do": the new amount, whatever else is mentioned.
  const target =
    new RegExp(
      String.raw`\b(?:make (?:it|that)|change (?:it|that|units?) to|set (?:it|units?) to|(?:change|increase|reduce|raise|lower|bump|update|correct|from)\b(?![^.?!;]*\b(?:time|deadline|samay|urgency|group)\b)[^.?!;]*?\bto|instead)\s+(${DIGITS}|${WORD})\b(?!\s*(?:am|pm|baje|%|:|h\b|hours?|hrs?|min))`,
      "i",
    ).exec(text) ??
    new RegExp(
      String.raw`\b(${DIGITS}|${WORD})\s*(?:units?\s*)?(?:kar(?:o|do| do|iye|ein| dijiye)|kijiye)\b`,
      "i",
    ).exec(text);
  if (target) return whole([value(target[1]!)]);

  const found = [
    ...text.matchAll(
      new RegExp(String.raw`(?<![\d.,])(${DIGITS}|${WORD})\s*(?:more\s+)?${UNIT}`, "gi"),
    ),
    ...text.matchAll(
      new RegExp(String.raw`(?<![\d.,])(${DIGITS}|${WORD})\s*(?:of\s+)?${GROUP}`, "gi"),
    ),
    ...text.matchAll(
      new RegExp(
        String.raw`\b(?:units?|quantity|qty|amount)\s*(?::|=|to|as|is)?\s*(${DIGITS}|${WORD})(?![\w.])`,
        "gi",
      ),
    ),
    ...text.matchAll(/(?:\bx|×)\s*(\d+)\b/gi),
    ...text.matchAll(/\b(no|zero)\s+(?:units?|blood|red cells?)\b/gi),
  ].filter((m) => !/\bmore\b/i.test(m[0]));
  if (found.length) return whole(found.map((m) => value(m[1]!)));

  // "I need 500", "500 chahiye".
  const wanted = new RegExp(
    String.raw`\b(?:needs?|want|requires?|give|send|arrange)\s+(?:me\s+)?(?:only\s+|just\s+)?(${DIGITS}|${WORD})\b(?!\s*(?:more|am|pm|:|h\b|hours?|hrs?|min))|(?<![\d.,])(${DIGITS}|${WORD})\s+chahiye\b`,
    "i",
  ).exec(text);
  if (wanted) return whole([value(wanted[1] ?? wanted[2]!)]);

  // The whole message is the amount: "0", "500", "2 please".
  const bare = new RegExp(
    String.raw`^\W*(?:just|only|sirf|bas|about)?\s*(${DIGITS}|${WORD})\s*(?:please|pls|only|chahiye)?\W*$`,
    "i",
  ).exec(text);
  if (bare) return whole([value(bare[1]!)]);

  const numbers = [
    ...text.matchAll(new RegExp(String.raw`(?<![\d.,])(?:${DIGITS})(?![\d%])`, "g")),
    ...text.matchAll(new RegExp(String.raw`\b(?:${WORD})\b`, "gi")),
  ].map((m) => value(m[0]));
  const relative =
    /\b(?:more|less|fewer|another|extra|additional|double|triple|half|couple|pair|dozen|aur|kam|zyada)\b/i.test(
      text,
    );
  return numbers.length || relative ? { numbers, relative } : undefined;
}

function whole(values: number[]): SpokenUnits {
  const distinct = [...new Set(values)];
  return distinct.length === 1 && Number.isInteger(distinct[0])
    ? { units: distinct[0]! }
    : { unclear: distinct };
}
