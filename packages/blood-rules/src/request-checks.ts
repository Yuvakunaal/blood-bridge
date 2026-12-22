import { formatGroup, type BloodGroup } from "./groups.js";
import { MAX_UNITS } from "./request.js";

/*
 * Checks a coordinator's request before it is saved, the way an experienced transfusion
 * coordinator would: when something does not add up, ask one short question with two or
 * three answers instead of saving. Pure and deterministic: the clock and time zone are
 * passed in. The hard rules (validateRequest) still run on save; these checks ask first.
 *
 * docs/chat-design.md lists every check.
 */

export type Urgency = "routine" | "urgent" | "emergency";

export const CHECK_IDS = [
  "missing_group",
  "missing_units",
  "missing_time",
  "missing_urgency",
  "time_past",
  "time_tomorrow",
  "time_soon",
  "time_ambiguous",
  "urgency_time",
  "units_unusual",
  "group_changed",
  "date_far",
  /** Not a check: a change asked for after sign-off, offered as a new request. */
  "locked",
  /** Not a check: cancelling a signed-off request, confirmed first. */
  "cancel_request",
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

/** What is understood so far. Any field may still be missing. */
export interface RequestDraft {
  recipient?: BloodGroup | undefined;
  units?: number | undefined;
  /** ISO 8601 date-time. */
  neededBy?: string | undefined;
  urgency?: Urgency | undefined;
}

/** A change one answer makes. Applied in code, then the draft is checked again. */
export interface ChoicePatch {
  recipient?: BloodGroup;
  units?: number;
  neededBy?: string;
  urgency?: Urgency;
}

export interface Choice {
  id: string;
  label: string;
  /** Values to set. */
  patch?: ChoicePatch;
  /** Accepts the question as asked: it is not asked again for the same values. */
  accept?: string | string[];
  /** Clears this field and asks for it again, for "Change the time". */
  clear?: keyof RequestDraft;
  /** Asks the coordinator to type the value; nothing changes yet. */
  type?: string;
}

export interface Question {
  id: CheckId;
  /** Fingerprint of the values asked about. Accepting it stores this key. */
  key: string;
  question: string;
  choices: Choice[];
}

export interface CheckInput {
  draft: RequestDraft;
  /** Keys of questions the coordinator already accepted. */
  accepted?: readonly string[];
  /** The time the coordinator typed, verbatim, such as "at 9" or "tomorrow". */
  neededByText?: string | undefined;
  /** The group of the previous request in this chat, if any. */
  previousGroup?: BloodGroup | undefined;
  /** True when this changes a saved draft, not a new request. */
  correcting?: boolean;
  /**
   * The needed-by the request had before this change, when only the time was given
   * ("change the time to 9"): the morning or evening choice stays on that day.
   */
  anchor?: string | undefined;
  /** A day said with no hour ("tomorrow", "Sunday"), as an instant on it. */
  day?: string | undefined;
  /** A clock time said with no day that has passed today, as tomorrow's instant. */
  tomorrow?: string | undefined;
  now: Date;
  /** IANA time zone for wording and "tonight", "tomorrow". Defaults to the runtime's. */
  timeZone?: string | undefined;
  /** The coordinator said "stat", "ASAP" or "now": offer a short window, not a clock. */
  asap?: boolean;
}

export const LIMITS = {
  /** Emergency is unusual when the units are needed later than this. */
  emergencyHours: 6,
  /** Routine is unusual when the units are needed sooner than this. */
  routineHours: 2,
  /** Less than this is asked about: is there enough time? */
  soonMinutes: 30,
  /** More units than this in one request is asked about. */
  unusualUnits: 4,
  /** Further ahead than this is asked about. */
  farDays: 7,
} as const;

const HOUR = 3_600_000;

/* ---- Time wording: "Sun 20 Dec, 21:04 (in 47 h)" ---- */

function parts(at: Date, timeZone?: string) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return p as Record<"weekday" | "day" | "month" | "hour" | "minute", string>;
}

/** "in 25 min", "in 47 h", "in 9 days", "12 min ago". */
export function formatFromNow(at: Date, now: Date): string {
  const minutes = Math.round((at.getTime() - now.getTime()) / 60_000);
  const span = Math.abs(minutes);
  const remainder = span % 60;
  const text =
    span < 60
      ? `${span} min`
      : span < 72 * 60
        ? `${Math.floor(span / 60)} h${remainder ? ` ${remainder} min` : ""}`
        : `${Math.round(span / 1440)} days`;
  if (span === 0) return "now";
  return minutes >= 0 ? `in ${text}` : `${text} ago`;
}

/** "Sun 20 Dec, 21:04 (in 47 h)": how every time reads in the chat. */
export function formatWhen(iso: string, now: Date, timeZone?: string): string {
  const at = new Date(iso);
  const p = parts(at, timeZone);
  return `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} (${formatFromNow(at, now)})`;
}

/** "21:04" in the given zone. */
function clock(at: Date, timeZone?: string) {
  const p = parts(at, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** "5 PM", "5:30 PM": a clock time as people say it. */
function spokenClock(at: Date, timeZone?: string) {
  const p = parts(at, timeZone);
  const hour = Number(p.hour);
  return `${hour % 12 || 12}${p.minute === "00" ? "" : `:${p.minute}`} ${hour < 12 ? "AM" : "PM"}`;
}

/** The instant at hh:mm on the same calendar day as `day`, in the given zone. */
export function atLocalTime(day: Date, hour: number, minute: number, timeZone?: string): Date {
  // Find the zone's offset at that moment by formatting, then correct the guess twice.
  let guess = new Date(day);
  for (let i = 0; i < 3; i++) {
    const p = parts(guess, timeZone);
    const diff = (hour - Number(p.hour)) * 60 + (minute - Number(p.minute));
    guess = new Date(guess.getTime() + diff * 60_000);
    guess.setUTCSeconds(0, 0);
  }
  return guess;
}

function addDays(at: Date, days: number) {
  return new Date(at.getTime() + days * 24 * HOUR);
}

/** The next time hh:mm comes round, from now. */
function nextAt(hour: number, minute: number, now: Date, timeZone?: string) {
  const today = atLocalTime(now, hour, minute, timeZone);
  return today.getTime() > now.getTime()
    ? today
    : atLocalTime(addDays(now, 1), hour, minute, timeZone);
}

/**
 * "Within N minutes", exactly on the clock: at 13:49 "within 1 hour" is 14:49. Only the
 * seconds are dropped, never minutes, so the deadline is never earlier than asked.
 */
export function fromNowExactly(now: Date, minutes: number): Date {
  return new Date(Math.floor(now.getTime() / 60_000) * 60_000 + minutes * 60_000);
}

/** Time choices: within an hour, tonight 23:00 (or tomorrow 08:00 late at night), type one. */
export function timeChoices(now: Date, timeZone?: string): Choice[] {
  const soon = fromNowExactly(now, 60);
  const tonight = atLocalTime(now, 23, 0, timeZone);
  const late = tonight.getTime() - now.getTime() < 2 * HOUR;
  const later = late ? atLocalTime(addDays(now, 1), 8, 0, timeZone) : tonight;
  return [
    { id: "within_hour", label: "Within 1 hour", patch: { neededBy: soon.toISOString() } },
    {
      id: late ? "tomorrow_0800" : "tonight_2300",
      label: late ? "Tomorrow 08:00" : "Tonight 23:00",
      patch: { neededBy: later.toISOString() },
    },
    {
      id: "pick_time",
      label: "Pick a time",
      type: "By when are the units needed? For example: today 22:30.",
    },
  ];
}

/**
 * "stat", "ASAP", "now": a short window, exactly on the clock ("within 30 min" at 13:49
 * is 14:19), and choosing it answers "is there time?" too.
 */
export function asapChoices(now: Date): Choice[] {
  const within = (minutes: number) => fromNowExactly(now, minutes).toISOString();
  const half = within(30);
  return [
    {
      id: "within_30",
      label: "Within 30 min",
      patch: { neededBy: half },
      accept: `time_soon:${half}`,
    },
    { id: "within_hour", label: "Within 1 hour", patch: { neededBy: within(60) } },
    {
      id: "pick_time",
      label: "Pick a time",
      type: "By when are the units needed? For example: today 22:30.",
    },
  ];
}

/* ---- Ambiguous times ---- */

/**
 * Whether a needed-by text names a day ("tomorrow", "Sun", "20 Dec", "20/12") rather than
 * only a time ("9", "21:00", "9 PM"). A time alone keeps the request's day.
 */
export function namesDay(text: string): boolean {
  return /\b(?:today|tonight|tonite|tomorrow|tmrw|tmr|yesterday|kal|aaj|parso|din|ghante|ghanta|now|asap|day|days|week|weekend|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|hours?|hrs?|mins?|minutes?)\b|\d{1,2}\s*[/-]\s*\d{1,2}|\d{4}-\d{2}-\d{2}|\bin\s+\d/i.test(
    text,
  );
}

/** "at 9", "by 9:30": an hour from 1 to 12 with no AM or PM. 24-hour forms are clear. */
export function ambiguousHour(text: string): { hour: number; minute: number } | undefined {
  const t = text.toLowerCase().replace(/^today\s+/, "");
  if (
    /\b(?:am|pm|a\.m\.?|p\.m\.?|morning|afternoon|evening|night|tonight|tonite|noon|midnight|hrs|hours|subah|shaam|sham|raat|dopahar|baje)\b/.test(
      t,
    )
  )
    return;
  // An hour on its own ("9", "9:30") or after at, by, around or before ("needed at 9").
  const m =
    /(?:^\s*|\b(?:at|by|around|before)\s+)(\d{1,2})(?:[:.](\d{2}))?\s*$|\b(?:at|by|around|before)\s+(\d{1,2})(?:[:.](\d{2}))?\b/.exec(
      t,
    );
  if (!m) return;
  const digits = m[1] ?? m[3]!;
  const hour = Number(digits);
  const minute = Number(m[2] ?? m[4] ?? 0);
  if (digits.length === 2 && digits.startsWith("0")) return; // "09:00" is 24-hour
  if (hour < 1 || hour > 12 || minute > 59) return;
  return { hour, minute };
}

/* ---- The checks, in the order they are asked ---- */

function asked(input: CheckInput, key: string) {
  return input.accepted?.includes(key) ?? false;
}

/**
 * The one question to ask before saving, or null when the draft can be saved.
 * Missing fields come first, one at a time; then the sanity checks.
 */
export function nextQuestion(input: CheckInput): Question | null {
  const { draft, now, timeZone } = input;
  const tz = timeZone;

  // Invalid values are said at once, before anything missing, and never kept: 0 is an
  // answer to refuse, not a field left out.
  if (draft.units !== undefined && draft.units < 1) {
    return {
      id: "units_unusual",
      key: `units_zero:${draft.units}`,
      question: `${draft.units} units: how many units are needed?`,
      choices: [
        { id: "one_unit", label: "1 unit", patch: { units: 1 } },
        { id: "two_units", label: "2 units", patch: { units: 2 } },
        {
          id: "type_units",
          label: "Type an amount",
          type: `How many units? Up to ${MAX_UNITS} in one request.`,
        },
      ],
    };
  }
  if (draft.units !== undefined && draft.units > MAX_UNITS) {
    // Over the limit: said at once, with answers that are all within it.
    return {
      id: "units_unusual",
      key: `units_over:${draft.units}`,
      question: `${draft.units} units is more than Blood Bridge handles in one request (at most ${MAX_UNITS}). For more, call the blood banks directly. How many units for this request?`,
      choices: [
        {
          id: "max_units",
          label: `${MAX_UNITS} units`,
          patch: { units: MAX_UNITS },
          accept: `units_unusual:${MAX_UNITS}`,
        },
        {
          id: "type_units",
          label: "Type an amount",
          type: `How many units? Up to ${MAX_UNITS} in one request.`,
        },
      ],
    };
  }
  if (draft.neededBy && Date.parse(draft.neededBy) <= now.getTime()) {
    return {
      id: "time_past",
      key: `time_past:${draft.neededBy}`,
      question: `That time has passed (${formatWhen(draft.neededBy, now, tz).replace(/ \(.*\)$/, "")}). By when are they needed?`,
      choices: timeChoices(now, tz),
    };
  }
  if (!draft.neededBy && input.tomorrow) {
    // "5 PM" after 17:00 with no day: tomorrow is offered, and only a yes takes it.
    const time = spokenClock(new Date(input.tomorrow), tz);
    return {
      id: "time_tomorrow",
      key: `time_tomorrow:${input.tomorrow}`,
      question: `${time} today has passed. Do you mean tomorrow at ${time}?`,
      choices: [
        {
          id: "yes_tomorrow",
          label: `Yes, tomorrow at ${time}`,
          patch: { neededBy: input.tomorrow },
        },
        {
          id: "pick_time",
          label: "Pick another time",
          type: "By when are the units needed? For example: tomorrow 09:00.",
        },
      ],
    };
  }
  if (!draft.recipient) {
    const prev = input.previousGroup;
    return {
      id: "missing_group",
      key: "missing_group",
      question: "Which blood group is the patient?",
      choices: [
        ...(prev
          ? [
              {
                id: "same_group",
                label: `Same as last time (${formatGroup(prev)})`,
                patch: { recipient: prev },
              },
            ]
          : []),
        {
          id: "type_group",
          label: "Type the group",
          type: "Type the patient's blood group, for example O negative.",
        },
      ],
    };
  }
  if (draft.units === undefined) {
    return {
      id: "missing_units",
      key: "missing_units",
      question: `How many units of ${formatGroup(draft.recipient)} red cells?`,
      choices: [
        { id: "one_unit", label: "1 unit", patch: { units: 1 } },
        { id: "two_units", label: "2 units", patch: { units: 2 } },
        {
          id: "type_units",
          label: "Type an amount",
          type: "How many units? Up to 10 in one request.",
        },
      ],
    };
  }
  if (!draft.neededBy && input.asap) {
    return {
      id: "missing_time",
      key: "missing_time",
      question: "Needed now, so I've marked it Emergency. How soon exactly?",
      choices: asapChoices(now),
    };
  }
  if (!draft.neededBy && input.day) {
    // "Tomorrow", "Sunday": the day is known, the hour is asked and never guessed.
    const day = new Date(input.day);
    const p = parts(day, tz);
    return {
      id: "missing_time",
      key: "missing_time",
      question: `At what time on ${p.weekday} ${p.day} ${p.month}?`,
      choices: [
        ...[9, 13, 18, 23]
          .map((hour) => atLocalTime(day, hour, 0, tz))
          .filter((t) => t.getTime() > now.getTime() + HOUR)
          .slice(0, 2)
          .map((t, i) => ({
            id: i ? "later_time" : "earlier_time",
            label: formatWhen(t.toISOString(), now, tz).replace(/ \(.*\)$/, ""),
            patch: { neededBy: t.toISOString() },
          })),
        {
          id: "pick_time",
          label: "Pick a time",
          type: "By when are the units needed? For example: tomorrow 09:00.",
        },
      ],
    };
  }
  if (!draft.neededBy) {
    return {
      id: "missing_time",
      key: "missing_time",
      question: "By when are they needed?",
      choices: timeChoices(now, tz),
    };
  }
  const at = new Date(draft.neededBy);
  const when = formatWhen(draft.neededBy, now, tz);
  const minutes = (at.getTime() - now.getTime()) / 60_000;

  const hint = input.neededByText ? ambiguousHour(input.neededByText) : undefined;
  const ambiguousKey = `time_ambiguous:${input.neededByText ?? ""}`;
  if (hint && !asked(input, ambiguousKey)) {
    // On the request's own day when only the time changes; otherwise the next 9 to come.
    const day = input.anchor ? new Date(input.anchor) : undefined;
    const at = (hour: number) =>
      day ? atLocalTime(day, hour, hint.minute, tz) : nextAt(hour, hint.minute, now, tz);
    let options = [at(hint.hour % 12), at((hint.hour % 12) + 12)]
      .filter((t) => !day || t.getTime() > now.getTime())
      .sort((a, b) => a.getTime() - b.getTime());
    if (!options.length)
      options = [
        nextAt(hint.hour % 12, hint.minute, now, tz),
        nextAt((hint.hour % 12) + 12, hint.minute, now, tz),
      ].sort((a, b) => a.getTime() - b.getTime());
    const choices: Choice[] = options.map((t, i) => ({
      id: i ? "later_time" : "earlier_time",
      label: formatWhen(t.toISOString(), now, tz).replace(/ \(.*\)$/, ""),
      patch: { neededBy: t.toISOString() },
      accept: ambiguousKey,
    }));
    if (choices.length < 2)
      choices.push({
        id: "pick_time",
        label: "Pick a time",
        type: "By when are the units needed? For example: tomorrow 09:00.",
      });
    return {
      id: "time_ambiguous",
      key: ambiguousKey,
      question: `"${input.neededByText!.trim()}": morning or evening?`,
      choices,
    };
  }
  if (/\btomorrow\b/i.test(input.neededByText ?? "")) {
    const hour = Number(parts(now, tz).hour);
    const key = `time_ambiguous:tomorrow:${draft.neededBy}`;
    if ((hour >= 23 || hour < 1) && !asked(input, key)) {
      // Before midnight "tomorrow" may mean the day after; just after it, today.
      const other = addDays(at, hour < 1 ? -1 : 1);
      const [first, second] = at < other ? [at, other] : [other, at];
      return {
        id: "time_ambiguous",
        key,
        question: "It's around midnight. Which day do you mean by tomorrow?",
        choices: [first, second].map((t, i) => ({
          id: i ? "later_day" : "earlier_day",
          label: formatWhen(t.toISOString(), now, tz).replace(/ \(.*\)$/, ""),
          patch: { neededBy: t.toISOString() },
          accept: key,
        })),
      };
    }
  }
  if (
    minutes < LIMITS.soonMinutes ||
    (minutes === LIMITS.soonMinutes && draft.urgency === "routine")
  ) {
    const key = `time_soon:${draft.neededBy}`;
    const lead = `That's only ${Math.round(minutes)} minutes away (${clock(at, tz)})`;
    // With the urgency still to ask, or Routine: one question covers both.
    if (!asked(input, key) && !draft.urgency)
      return {
        id: "time_soon",
        key,
        question: `${lead}. How urgent is it?`,
        choices: [
          { id: "emergency", label: "Emergency", patch: { urgency: "emergency" }, accept: key },
          { id: "urgent", label: "Urgent", patch: { urgency: "urgent" }, accept: key },
          { id: "change_time", label: "Change the time", clear: "neededBy" },
        ],
      };
    const routineKey = `urgency_time:routine:${draft.neededBy}`;
    if (!asked(input, key) && draft.urgency === "routine" && !asked(input, routineKey))
      return {
        id: "time_soon",
        key,
        question: `${lead}, and it's marked Routine. Is there time for transport and checks, and is Routine right?`,
        choices: [
          { id: "to_urgent", label: "Make it Urgent", patch: { urgency: "urgent" }, accept: key },
          {
            id: "to_emergency",
            label: "Make it Emergency",
            patch: { urgency: "emergency" },
            accept: key,
          },
          { id: "keep_routine", label: "Keep Routine", accept: [key, routineKey] },
          { id: "change_time", label: "Change the time", clear: "neededBy" },
        ],
      };
    if (!asked(input, key))
      return {
        id: "time_soon",
        key,
        question: `That's only ${Math.round(minutes)} minutes away (${clock(at, tz)}). Is there time for transport and checks?`,
        choices: [
          { id: "keep_time", label: "Keep this time", accept: key },
          { id: "change_time", label: "Change the time", clear: "neededBy" },
        ],
      };
  }
  if (!draft.urgency) {
    return {
      id: "missing_urgency",
      key: "missing_urgency",
      question: "How urgent is it?",
      choices: [
        { id: "routine", label: "Routine", patch: { urgency: "routine" } },
        { id: "urgent", label: "Urgent", patch: { urgency: "urgent" } },
        { id: "emergency", label: "Emergency", patch: { urgency: "emergency" } },
      ],
    };
  }
  const hours = minutes / 60;
  const urgencyKey = `urgency_time:${draft.urgency}:${draft.neededBy}`;
  // Confirmed once for this request: not asked again unless the time moved the wrong way
  // (Emergency needed later still, Routine needed sooner still).
  const confirmed = (input.accepted ?? []).some((key) => {
    const [id, urgency, iso] = key.split(/:(?=[a-z]+:|\d{4}-)/);
    if (id !== "urgency_time" || urgency !== draft.urgency || !iso) return false;
    const before = Date.parse(iso);
    return draft.urgency === "emergency" ? at.getTime() <= before : at.getTime() >= before;
  });
  if (
    draft.urgency === "emergency" &&
    hours > LIMITS.emergencyHours &&
    !asked(input, urgencyKey) &&
    !confirmed
  ) {
    return {
      id: "urgency_time",
      key: urgencyKey,
      question: `You marked this Emergency, but it's needed ${formatFromNow(at, now)} (${when.replace(/ \(.*\)$/, "")}). Is that right?`,
      choices: [
        { id: "keep_emergency", label: "Keep as Emergency", accept: urgencyKey },
        { id: "to_urgent", label: "Change to Urgent", patch: { urgency: "urgent" } },
        { id: "change_time", label: "Change the time", clear: "neededBy" },
      ],
    };
  }
  if (
    draft.urgency === "routine" &&
    hours < LIMITS.routineHours &&
    !asked(input, urgencyKey) &&
    !confirmed
  ) {
    return {
      id: "urgency_time",
      key: urgencyKey,
      question: `You marked this Routine, but it's needed ${formatFromNow(at, now)} (${clock(at, tz)}). Is that right?`,
      choices: [
        { id: "keep_routine", label: "Keep as Routine", accept: urgencyKey },
        { id: "to_urgent", label: "Change to Urgent", patch: { urgency: "urgent" } },
        { id: "change_time", label: "Change the time", clear: "neededBy" },
      ],
    };
  }
  const unitsKey = `units_unusual:${draft.units}`;
  if (draft.units > LIMITS.unusualUnits && !asked(input, unitsKey)) {
    return {
      id: "units_unusual",
      key: unitsKey,
      question: `${draft.units} units is more than usual for one request. Is that right?`,
      choices: [
        { id: "keep_units", label: `Keep ${draft.units} units`, accept: unitsKey },
        {
          id: "four_units",
          label: `Change to ${LIMITS.unusualUnits} units`,
          patch: { units: LIMITS.unusualUnits },
        },
        {
          id: "type_units",
          label: "Type an amount",
          type: "How many units? Up to 10 in one request.",
        },
      ],
    };
  }
  const prev = input.previousGroup;
  const groupKey = `group_changed:${prev}:${draft.recipient}`;
  if (prev && prev !== draft.recipient && !input.correcting && !asked(input, groupKey)) {
    return {
      id: "group_changed",
      key: groupKey,
      question: `Last request was ${formatGroup(prev)}, this one is ${formatGroup(draft.recipient)}. New patient?`,
      choices: [
        { id: "new_patient", label: "Yes, new patient", accept: groupKey },
        { id: "keep_previous", label: `Use ${formatGroup(prev)}`, patch: { recipient: prev } },
      ],
    };
  }
  const farKey = `date_far:${draft.neededBy}`;
  if (hours > LIMITS.farDays * 24 && !asked(input, farKey)) {
    return {
      id: "date_far",
      key: farKey,
      question: `That's ${formatFromNow(at, now).replace("in ", "")} away (${when.replace(/ \(.*\)$/, "")}). Is the date right?`,
      choices: [
        { id: "keep_date", label: "Keep this date", accept: farKey },
        { id: "change_time", label: "Change the time", clear: "neededBy" },
      ],
    };
  }
  return null;
}

/** Apply one answer: set values, accept the question, or clear a field to ask again. */
export function applyChoice(
  draft: RequestDraft,
  accepted: readonly string[],
  choice: Choice,
): { draft: RequestDraft; accepted: string[] } {
  const next: RequestDraft = { ...draft, ...choice.patch };
  if (choice.clear) delete next[choice.clear];
  return { draft: next, accepted: [...accepted, ...[choice.accept ?? []].flat()] };
}
