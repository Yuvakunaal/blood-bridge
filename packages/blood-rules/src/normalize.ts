import type { AboGroup, BloodGroup } from "./groups.js";

export type NormalizeRefusalCode = "missing" | "missing_rh" | "rare" | "ambiguous" | "unknown";

export type NormalizeResult =
  | { ok: true; group: BloodGroup }
  | { ok: false; code: NormalizeRefusalCode; reason: string; question: string };

const MAX_INPUT_LENGTH = 40;

/** Dashes and minus signs people paste in place of "-". */
const DASHES = /[‐‑‒–—−﹣－]/g;

const POSITIVE = new Set(["+", "+ve", "ve+", "pos", "positive", "plus", "(+)"]);
const NEGATIVE = new Set(["-", "-ve", "ve-", "neg", "negative", "minus", "(-)"]);

/** Rare groups that must never map to a standard group (section 12.1). */
const RARE = /\bbombay\b|\bpara-?bombay\b|\boh\b|\bhh\b/;

const LIST = "O+, O−, A+, A−, B+, B−, AB+ or AB−";

/**
 * Turn the ways people write a blood group into one of the eight standard values
 * (docs/blood_bridge.md, section 10.2). "O neg", "O-ve", "O negative", "o−" and "O minus"
 * all become "O-".
 *
 * Anything it cannot read with certainty is refused with a question for the coordinator.
 * It never guesses: "C+", "Bombay", "AB" with no Rh sign and "0+" (a zero) are refused.
 */
export function normalizeBloodGroup(input: unknown): NormalizeResult {
  if (typeof input !== "string" || input.trim() === "") {
    return refuse(
      "missing",
      "No blood group was given.",
      `Which blood group is the patient? For example ${LIST}.`,
    );
  }
  const raw = input.trim();
  if (raw.length > MAX_INPUT_LENGTH) {
    return unknown(raw);
  }
  let text = raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(DASHES, "-")
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "");
  text = text.replace(/^(?:blood (?:group|type)|group|type)\s*:?\s*/, "");

  if (RARE.test(text)) {
    return refuse(
      "rare",
      "Rare groups such as Bombay (Oh) are out of scope.",
      "Blood Bridge covers the eight standard groups only. For a rare group, contact a blood bank directly.",
    );
  }
  if (/^0/.test(text)) {
    return refuse(
      "ambiguous",
      `"${raw}" starts with the digit zero, not the letter O.`,
      "Did you mean the letter O? Please write the group as O+ or O−.",
    );
  }

  const match = /^(ab|a|b|o)\s*(.*)$/.exec(text);
  if (!match) {
    return unknown(raw);
  }
  const abo = match[1]!.toUpperCase() as AboGroup;
  let rh = match[2]!.replace(/\s+/g, "").replace(/^rhd?/, "");
  if (/^-(?:positive|negative|pos|neg)$/.test(rh)) {
    rh = rh.slice(1);
  }

  if (rh === "") {
    return refuse(
      "missing_rh",
      `"${raw}" has no Rh sign.`,
      `Is it ${abo} positive (${abo}+) or ${abo} negative (${abo}−)?`,
    );
  }
  if (POSITIVE.has(rh)) {
    return { ok: true, group: `${abo}+` as BloodGroup };
  }
  if (NEGATIVE.has(rh)) {
    return { ok: true, group: `${abo}-` as BloodGroup };
  }
  return unknown(raw);
}

function unknown(raw: string): NormalizeResult {
  const shown = raw.length > MAX_INPUT_LENGTH ? `${raw.slice(0, MAX_INPUT_LENGTH)}…` : raw;
  return refuse(
    "unknown",
    `"${shown}" is not a blood group Blood Bridge can read.`,
    `Please write the patient's group as one of ${LIST}.`,
  );
}

function refuse(code: NormalizeRefusalCode, reason: string, question: string): NormalizeResult {
  return { ok: false, code, reason, question };
}
