import {
  BLOOD_GROUPS,
  LOW_STOCK_UNITS,
  STALE_AFTER_MINUTES,
  donorsFor,
  formatFromNow,
  formatGroup,
  normalizeBloodGroup,
  stockLevel,
  type BloodGroup,
} from "@bb/blood-rules";

/*
 * A bank's stock, written by code for the chat: every group it reported, with units,
 * earliest expiry and how fresh the figure is. When there is a patient, a column says
 * whether each group can be given, from blood-rules (never the model's opinion).
 */

export interface StockRow {
  group: string;
  units: number;
  earliestExpiry: string | null;
  updatedAt: string;
  /** When the bank's staff last edited this row, or null when no edit is recorded. */
  editedAt?: string | null;
}

/** Blood groups named in a message: "AB+", "O neg", "o-ve", "B positive". */
export function mentionedGroups(text: string): BloodGroup[] {
  const found: BloodGroup[] = [];
  const re =
    /\b(AB|A|B|O)\s?(\+|−|-|\+ve\b|-ve\b|pos(?:itive)?\b|neg(?:ative)?\b|plus\b|minus\b)/gi;
  for (const m of text.matchAll(re)) {
    const g = normalizeBloodGroup(m[0]);
    if (g.ok && !found.includes(g.group)) found.push(g.group);
  }
  return found;
}

function day(value: string | null) {
  if (!value) return "none";
  const at = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  if (Number.isNaN(at.getTime())) return value;
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "Northgate Blood Centre" -> "Northgate": how staff name the bank. */
function shortName(bankName: string) {
  return bankName.replace(/ (?:Blood Centre|Blood Bank|Hospital Blood Bank)$/, "");
}

/** The bank's last recorded staff edit among the rows, if there is one. */
export function lastStaffEdit(rows: { editedAt?: string | null }[]): Date | undefined {
  const times = rows.map((r) => Date.parse(r.editedAt ?? "")).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)) : undefined;
}

/**
 * "Stock updated by Northgate staff at 21:04" when the bank recorded a staff edit, at
 * that edit's time. Otherwise "Stock as of 21:04", the time it was read: the sample's
 * untouched rows age by themselves, and no one edited them. The day is added when it
 * isn't today.
 */
export function staffUpdateLine(
  rows: { editedAt?: string | null }[],
  bankName: string,
  now: Date,
  timeZone?: string,
) {
  if (!rows.length) return "";
  const edit = lastStaffEdit(rows);
  const at = edit ?? now;
  const zone = timeZone ? { timeZone } : {};
  const clock = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...zone,
  });
  const dayOf = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...zone });
  const day = dayOf(at) === dayOf(now) ? "" : ` on ${dayOf(at)}`;
  return edit
    ? `Stock updated by ${shortName(bankName)} staff at ${clock}${day}`
    : `Stock as of ${clock}${day}`;
}

function ago(value: string, now: Date) {
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? value : formatFromNow(at, now);
}

/** Whether this group can be given to the patient, and in which order of choice. */
function fit(group: BloodGroup, recipient: BloodGroup) {
  const order = donorsFor(recipient);
  const i = order.indexOf(group);
  // Marked up so the chat can colour the answer: strong is "yes", em is "no".
  if (i < 0) return "*No*";
  return i === 0 ? "**Yes**, same group" : `**Yes**, choice ${i + 1}`;
}

export interface StockTableOptions {
  bankName: string;
  now?: Date;
  /** The signed-off request's group, for the "can be given" column. */
  recipient?: BloodGroup;
  /** Groups the coordinator asked about: answered first, in a sentence. */
  focus?: BloodGroup[];
  /** The time zone for the staff update time. Defaults to this browser's. */
  timeZone?: string;
}

export function stockReply(rows: StockRow[], options: StockTableOptions): string {
  const now = options.now ?? new Date();
  const known = rows.filter((r): r is StockRow & { group: BloodGroup } =>
    (BLOOD_GROUPS as readonly string[]).includes(r.group),
  );
  const byGroup = new Map(known.map((r) => [r.group, r]));
  const focus = options.focus ?? [];
  const order = [...focus, ...BLOOD_GROUPS.filter((g) => !focus.includes(g))].filter((g) =>
    byGroup.has(g),
  );
  const total = known.reduce((n, r) => n + Math.max(0, r.units), 0);
  const newest = known
    .map((r) => Date.parse(r.updatedAt))
    .filter(Number.isFinite)
    .sort((a, b) => b - a)[0];

  const lines: string[] = [];
  for (const g of focus) {
    const r = byGroup.get(g);
    lines.push(
      r && r.units > 0
        ? `**${formatGroup(g)}: ${r.units} ${r.units === 1 ? "unit" : "units"}** at ${options.bankName}, earliest expiry ${day(r.earliestExpiry)}, updated ${ago(r.updatedAt, now)}.`
        : `**${options.bankName} has no ${formatGroup(g)} red cells** right now.`,
    );
  }
  if (!order.length) {
    lines.push(`${options.bankName} reported no red cell stock.`);
    return lines.join("\n");
  }
  if (lines.length) lines.push("");
  lines.push(
    `${options.bankName} red cell stock: ${total} ${total === 1 ? "unit" : "units"} in ${order.length} groups${newest ? `, last updated ${formatFromNow(new Date(newest), now)}` : ""}.`,
    "",
  );
  const head = ["Group", "Units", "Expires", "Updated"];
  if (options.recipient) head.push(`For ${formatGroup(options.recipient)} patient`);
  lines.push(`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`);
  for (const g of order) {
    const r = byGroup.get(g)!;
    const cells = [
      formatGroup(g),
      String(r.units),
      r.units > 0 ? day(r.earliestExpiry) : "none",
      ago(r.updatedAt, now),
    ];
    if (options.recipient) cells.push(fit(g, options.recipient));
    lines.push(`| ${cells.join(" | ")} |`);
  }
  const staff = staffUpdateLine(known, options.bankName, now, options.timeZone);
  if (staff) lines.push("", `${staff}.`);
  return lines.join("\n");
}

/*
 * A question about the stock, answered by code from the rows: which group has the most
 * or fewest units, what expires first, what is low or out, the total, and which figures
 * are freshest or oldest. The model never computes these.
 */
export type StockAsk =
  | "most"
  | "fewest"
  | "expiring"
  | "low"
  | "out"
  | "total"
  | "freshest"
  | "stalest"
  /** "How fresh is that data?": every group's update time. */
  | "updated"
  /** "Do they have enough for my patient?" */
  | "enough";

export function stockAsk(text: string): StockAsk | undefined {
  const t = text.replace(/\bat least\b/gi, "");
  if (
    /\bhow (?:fresh|old|recent|current|up to date|stale)\b|\bwhen (?:was|were) (?:it|they|that|this|these|those|the (?:stock|data|figures|numbers)) (?:last )?updated\b|\bis (?:it|that|this|the (?:stock|data)) (?:fresh|current|up to date|recent)\b/i.test(
      t,
    )
  )
    return "updated";
  if (/\b(?:enough|sufficient|cover(?:s|ed)?)\b/i.test(t)) return "enough";
  if (
    /\b(?:most recently|freshest|newest)\b|\b(?:latest|most recent|last)\s+updated?\b|\bupdated (?:most recently|last)\b/i.test(
      t,
    )
  )
    return "freshest";
  if (
    /\b(?:oldest|stalest|least recent(?:ly)?)\b|\bnot (?:been )?updated\b|\bout of date\b/i.test(t)
  )
    return "stalest";
  if (
    /\bout of stock\b|\b(?:none|nothing|zero|no units?) left\b|\brun(?:ning)? out\b|\bempty\b/i.test(
      t,
    )
  )
    return "out";
  if (/\bexpir\w*|\bshelf life\b|\buse first\b/i.test(t)) return "expiring";
  if (/\b(?:min(?:imum)?|least|lowest|fewest|smallest|scarcest)\b/i.test(t)) return "fewest";
  if (
    /\b(?:max(?:imum)?|most|highest|largest|biggest|greatest|plenty)\b(?!\s+(?:urgent|important|likely|common|recent))/i.test(
      t,
    )
  )
    return "most";
  if (/\b(?:low|short|scarce|critical)\b|\brunning low\b/i.test(t)) return "low";
  if (
    /\b(?:total|overall|altogether|in all|combined|sum)\b|\bhow many units\b/i.test(t) &&
    mentionedGroups(t).length === 0
  )
    return "total";
}

function units(n: number) {
  return `${n} ${n === 1 ? "unit" : "units"}`;
}

function names(groups: string[]) {
  const shown = groups.map((g) => formatGroup(g as BloodGroup));
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

export interface StockAnswerOptions {
  bankName: string;
  now?: Date;
  recipient?: BloodGroup;
  /** How long ago the bank sent these figures, when they are reused without asking. */
  reusedFrom?: string;
  /** Units the request needs, for "is there enough?". */
  unitsNeeded?: number;
  /** The time zone for the staff update time. Defaults to this browser's. */
  timeZone?: string;
}

/** A direct answer to one stock question, then the figures it rests on. */
export function stockAnswer(rows: StockRow[], ask: StockAsk, options: StockAnswerOptions): string {
  const now = options.now ?? new Date();
  const bank = options.bankName;
  const known = rows.filter((r) => (BLOOD_GROUPS as readonly string[]).includes(r.group));

  const inOrder = (a: StockRow, b: StockRow) =>
    BLOOD_GROUPS.indexOf(a.group as BloodGroup) - BLOOD_GROUPS.indexOf(b.group as BloodGroup);
  const patient = options.recipient ? formatGroup(options.recipient) : undefined;
  /** Whether the answer's groups can be given to this patient, from blood-rules. */
  const forPatient = (groups: string[]) => {
    if (!options.recipient) return "";
    const ok = groups.filter((g) => donorsFor(options.recipient!).includes(g as BloodGroup));
    if (ok.length === groups.length)
      return ` ${groups.length > 1 ? "All can" : "It can"} be given to the ${patient} patient.`;
    if (!ok.length)
      return ` ${groups.length > 1 ? "None of these can" : "It can't"} be given to the ${patient} patient.`;
    return ` Of these, ${names(ok)} can be given to the ${patient} patient.`;
  };
  const list = (rs: StockRow[], value: (r: StockRow) => string) =>
    rs.map((r) => `${formatGroup(r.group as BloodGroup)} ${value(r)}`).join(", ");
  const newest = Math.max(...known.map((r) => Date.parse(r.updatedAt)).filter(Number.isFinite));
  const edited = lastStaffEdit(known);
  const updated = Number.isFinite(newest)
    ? `stock updated ${formatFromNow(new Date(newest), now)}`
    : "";
  const source = options.reusedFrom
    ? `\n\nFrom ${bank}'s reply ${options.reusedFrom}${updated ? ` (${updated})` : ""}. Nothing new was sent; say 'check Northgate again' to refresh.`
    : updated
      ? `\n\n${staffUpdateLine(known, bank, now, options.timeZone)}${edited ? ` (${formatFromNow(edited, now)})` : ""}.`
      : "";

  if (!known.length) return `${bank} reported no red cell stock.${source}`;
  switch (ask) {
    case "most":
    case "fewest": {
      const most = ask === "most";
      const sorted = [...known].sort(
        (a, b) => (most ? b.units - a.units : a.units - b.units) || inOrder(a, b),
      );
      const edge = sorted[0]!.units;
      if (most && edge <= 0) return `${bank} reported no red cell units in any group.${source}`;
      const tops = sorted.filter((r) => r.units === edge);
      const rest = sorted.filter((r) => r.units !== edge).slice(0, 3);
      const groups = tops.map((r) => r.group);
      const head =
        !most && edge <= 0
          ? `**${names(groups)} ${tops.length > 1 ? "are" : "is"} out of stock** at ${bank}.`
          : `**${names(groups)} ${tops.length > 1 ? "have" : "has"} the ${most ? "most" : "fewest"}** at ${bank}: **${units(edge)}${tops.length > 1 ? " each" : ""}**.`;
      const next = rest.length ? ` Next: ${list(rest, (r) => String(r.units))}.` : "";
      return `${head}${forPatient(groups)}${next}${source}`;
    }
    case "expiring": {
      const dated = known
        .filter((r) => r.units > 0 && r.earliestExpiry)
        .sort((a, b) => a.earliestExpiry!.localeCompare(b.earliestExpiry!) || inOrder(a, b));
      if (!dated.length) return `${bank} reported no expiry dates.${source}`;
      const first = dated[0]!;
      const tops = dated.filter((r) => r.earliestExpiry === first.earliestExpiry);
      const at = new Date(`${first.earliestExpiry!.slice(0, 10)}T00:00:00`);
      const head = `**${names(tops.map((r) => r.group))} ${tops.length > 1 ? "expire" : "expires"} first** at ${bank}: earliest unit ${day(first.earliestExpiry)} (${formatFromNow(at, now)}), ${list(tops, (r) => `has ${units(r.units)}`)}.`;
      const rest = dated.filter((r) => !tops.includes(r)).slice(0, 3);
      const next = rest.length ? ` Next: ${list(rest, (r) => day(r.earliestExpiry))}.` : "";
      return `${head}${forPatient(tops.map((r) => r.group))}${next}${source}`;
    }
    case "low":
    case "out": {
      const out = known.filter((r) => stockLevel(r.units) === "none").sort(inOrder);
      const low = known
        .filter((r) => stockLevel(r.units) === "low")
        .sort((a, b) => a.units - b.units || inOrder(a, b));
      const outText = out.length
        ? `**${names(out.map((r) => r.group))} ${out.length > 1 ? "are" : "is"} out of stock** at ${bank}.`
        : `**No group is out of stock** at ${bank}.`;
      const lowText = low.length
        ? `**${low.length} ${low.length > 1 ? "groups are" : "group is"} low** (${LOW_STOCK_UNITS} units or fewer): ${list(low, (r) => String(r.units))}.`
        : `No group is low (${LOW_STOCK_UNITS} units or fewer).`;
      const groups = [...out, ...low].map((r) => r.group);
      const head =
        ask === "out"
          ? `${outText} ${low.length ? lowText : ""}`
          : `${lowText} ${out.length ? outText : ""}`;
      return `${head.trim()}${groups.length ? forPatient(groups) : ""}${source}`;
    }
    case "total": {
      const total = known.reduce((n, r) => n + Math.max(0, r.units), 0);
      const stocked = known.filter((r) => r.units > 0).length;
      const sorted = [...known].sort((a, b) => b.units - a.units || inOrder(a, b));
      const most = sorted[0]!;
      const fewest = sorted.at(-1)!;
      const usable = options.recipient
        ? known
            .filter((r) => donorsFor(options.recipient!).includes(r.group as BloodGroup))
            .reduce((n, r) => n + Math.max(0, r.units), 0)
        : undefined;
      return `**${units(total)}** of red cells at ${bank}, in ${stocked} of ${known.length} groups. Most: ${formatGroup(most.group as BloodGroup)} (${most.units}). Fewest: ${formatGroup(fewest.group as BloodGroup)} (${fewest.units}).${usable !== undefined ? ` ${units(usable)} can be given to the ${patient} patient.` : ""}${source}`;
    }
    case "freshest":
    case "stalest": {
      const times = known.filter((r) => Number.isFinite(Date.parse(r.updatedAt)));
      if (!times.length) return `${bank} gave no update times.${source}`;
      const pick = ask === "freshest" ? Math.max : Math.min;
      const edge = pick(...times.map((r) => Date.parse(r.updatedAt)));
      const tops = times.filter((r) => Date.parse(r.updatedAt) === edge).sort(inOrder);
      const age = formatFromNow(new Date(edge), now);
      const stale = (now.getTime() - edge) / 60_000 > STALE_AFTER_MINUTES;
      return `**${names(tops.map((r) => r.group))}** ${tops.length > 1 ? "were" : "was"} updated ${ask === "freshest" ? "most recently" : "longest ago"} at ${bank}: ${age}.${stale ? " That figure may be out of date; ask Northgate to recheck before relying on it." : ""}${source}`;
    }
    case "updated": {
      // Every group older than the newest figures is named, oldest first.
      const times = known.filter((r) => Number.isFinite(Date.parse(r.updatedAt)));
      if (!times.length) return `${bank} gave no update times.${source}`;
      const newestAt = Math.max(...times.map((r) => Date.parse(r.updatedAt)));
      const older = times
        .filter((r) => newestAt - Date.parse(r.updatedAt) >= 60_000)
        .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt) || inOrder(a, b));
      const ageOf = (t: number) => formatFromNow(new Date(t), now);
      const stale = older.some(
        (r) => (now.getTime() - Date.parse(r.updatedAt)) / 60_000 > STALE_AFTER_MINUTES,
      );
      const head = older.length
        ? `**${times.length - older.length} of ${times.length} groups were updated ${ageOf(newestAt)}** at ${bank}. Older: ${older.map((r) => `${formatGroup(r.group as BloodGroup)} (${ageOf(Date.parse(r.updatedAt))})`).join(", ")}.`
        : `**All ${times.length} groups were updated ${ageOf(newestAt)}** at ${bank}.`;
      return `${head}${stale ? " Some figures may be out of date; ask Northgate to recheck before relying on them." : ""}${source}`;
    }
    case "enough": {
      if (!options.recipient || !options.unitsNeeded)
        return `There's no signed-off request to compare ${bank}'s stock with.${source}`;
      const need = options.unitsNeeded;
      const donors = donorsFor(options.recipient);
      const usable = known
        .filter((r) => donors.includes(r.group as BloodGroup) && r.units > 0)
        .sort(
          (a, b) => donors.indexOf(a.group as BloodGroup) - donors.indexOf(b.group as BloodGroup),
        );
      const exact = usable.find((r) => r.group === options.recipient);
      const total = usable.reduce((n, r) => n + r.units, 0);
      const head =
        exact && exact.units >= need
          ? `**Yes.** ${bank} has ${units(exact.units)} of ${patient} red cells, which covers the ${units(need)} needed.`
          : total >= need
            ? `**Yes, with substitutes.** ${patient} alone has ${units(exact?.units ?? 0)}, but compatible groups cover the ${units(need)} needed: ${list(usable, (r) => String(r.units))}.`
            : `**No.** ${bank} has ${units(total)} that can be given to the ${patient} patient, short of the ${units(need)} needed.`;
      return `${head} Nothing is reserved until Northgate confirms it.${source}`;
    }
  }
}
