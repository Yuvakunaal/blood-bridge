import type { BloodGroup } from "./groups.js";
import { normalizeBloodGroup } from "./normalize.js";

/** Above this many units, the coordinator is asked to call the bank (section 12.1). */
export const MAX_UNITS = 10;

export type Component = "red_cells";

export interface RequestInput {
  /** The patient's blood group as written, such as "O neg". */
  group?: unknown;
  /** Number of units. Integers, or a string of digits. */
  units?: unknown;
  /** The component as written. Missing means red cells, the only one supported. */
  component?: unknown;
  /** ISO 8601 date-time with a time zone, such as "2026-12-18T14:30:00+05:30". */
  neededBy?: unknown;
}

export interface ValidRequest {
  recipient: BloodGroup;
  component: Component;
  units: number;
  /** UTC ISO string. */
  neededBy: string;
}

export type RequestField = "group" | "units" | "component" | "neededBy";

export interface RequestProblem {
  field: RequestField;
  code: string;
  reason: string;
  question: string;
}

export type RequestResult =
  { ok: true; request: ValidRequest } | { ok: false; problems: RequestProblem[] };

const RED_CELLS = new Set([
  "red cells",
  "red cell",
  "red blood cells",
  "red blood cell",
  "rbc",
  "rbcs",
  "prbc",
  "prbcs",
  "packed red cells",
  "packed red blood cells",
  "packed rbc",
  "packed rbcs",
  "packed cells",
  "prc",
  "pcv",
  "rcc",
  "red cell concentrate",
]);

/** Components people ask for that follow other rules (section 5.3). */
const OTHER_COMPONENTS: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:ffp|fresh frozen plasma|plasma)\b/, "Plasma"],
  [/\b(?:platelets?|plt|rdp|sdp|apheresis platelets?)\b/, "Platelets"],
  [/\b(?:cryo|cryoprecipitate)\b/, "Cryoprecipitate"],
  [/\b(?:whole blood|wb)\b/, "Whole blood"],
  [/\bgranulocytes?\b/, "Granulocytes"],
];

const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Check a coordinator's request against the rules in section 12.1 before anything is
 * saved or any bank is contacted. Every problem comes back with a question to ask, and
 * nothing is guessed.
 */
export function validateRequest(input: RequestInput, now: Date): RequestResult {
  const problems: RequestProblem[] = [];

  const group = normalizeBloodGroup(input.group);
  if (!group.ok) {
    problems.push({
      field: "group",
      code: group.code,
      reason: group.reason,
      question: group.question,
    });
  }
  const units = checkUnits(input.units);
  if (typeof units !== "number") problems.push(units);
  const component = checkComponent(input.component);
  if (component !== "red_cells") problems.push(component);
  const neededBy = checkNeededBy(input.neededBy, now);
  if (typeof neededBy !== "string") problems.push(neededBy);

  if (problems.length || !group.ok || typeof units !== "number" || typeof neededBy !== "string") {
    return { ok: false, problems };
  }
  return { ok: true, request: { recipient: group.group, component: "red_cells", units, neededBy } };
}

function checkUnits(value: unknown): number | RequestProblem {
  const ask = "How many units of red cells are needed? Please give a whole number from 1 to 10.";
  if (value === undefined || value === null || value === "") {
    return {
      field: "units",
      code: "missing",
      reason: "No number of units was given.",
      question: ask,
    };
  }
  let units: number;
  if (typeof value === "number") {
    units = value;
  } else if (typeof value === "string" && /^\s*\d+\s*$/.test(value)) {
    units = Number(value);
  } else {
    return {
      field: "units",
      code: "not_a_number",
      reason: `"${String(value)}" is not a number of units.`,
      question: ask,
    };
  }
  if (!Number.isInteger(units)) {
    return {
      field: "units",
      code: "not_a_number",
      reason: `${units} is not a whole number of units.`,
      question: ask,
    };
  }
  if (units < 1) {
    return {
      field: "units",
      code: "too_few",
      reason: `${units} units is not a valid request.`,
      question: ask,
    };
  }
  if (units > MAX_UNITS) {
    return {
      field: "units",
      code: "too_many",
      reason: `${units} units is more than Blood Bridge handles in one request (at most ${MAX_UNITS}).`,
      question: "For a request this large, please call the blood banks directly.",
    };
  }
  return units;
}

function checkComponent(value: unknown): Component | RequestProblem {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    return "red_cells";
  }
  const text = String(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (RED_CELLS.has(text)) {
    return "red_cells";
  }
  for (const [pattern, name] of OTHER_COMPONENTS) {
    if (pattern.test(text)) {
      return {
        field: "component",
        code: "unsupported",
        reason: `${name} is not supported. Blood Bridge covers red cell units only.`,
        question: `${name} follows different rules. Please contact the blood bank directly for it.`,
      };
    }
  }
  return {
    field: "component",
    code: "unknown",
    reason: `"${String(value)}" is not a component Blood Bridge recognises.`,
    question: "Blood Bridge handles red cell units only. Is this a request for red cells?",
  };
}

function checkNeededBy(value: unknown, now: Date): string | RequestProblem {
  const ask = "By what time are the units needed? Please give a clear date and time.";
  if (value === undefined || value === null || value === "") {
    return {
      field: "neededBy",
      code: "missing",
      reason: "No needed-by time was given.",
      question: ask,
    };
  }
  if (typeof value !== "string" || !ISO_DATE_TIME.test(value) || Number.isNaN(Date.parse(value))) {
    return {
      field: "neededBy",
      code: "unclear",
      reason: `"${String(value)}" is not a clear date and time.`,
      question: ask,
    };
  }
  const time = Date.parse(value);
  if (time <= now.getTime()) {
    return {
      field: "neededBy",
      code: "passed",
      reason: "That needed-by time has already passed.",
      question: "The time given is in the past. By what time are the units needed?",
    };
  }
  return new Date(time).toISOString();
}
