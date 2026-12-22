import { holdPattern } from "../sites.js";
import { formatDate } from "@bb/ui";
import { readStock, readHolds } from "./staff-reads.js";

type Stock = Extract<Awaited<ReturnType<typeof readStock>>, { ok: true }>;
async function stockFor(results: unknown[]) {
  const result = results.find(
    (r): r is Stock => !!r && typeof r === "object" && "weekExpiries" in r,
  );
  if (result) return result;
  const fresh = await readStock({});
  return fresh.ok ? fresh : undefined;
}
function expiryLine(stock: Stock, mixed: boolean) {
  const dates = stock.weekExpiries
    .map((r) => r.group + " " + formatDate(r.earliestExpiry))
    .join(", ");
  if (!dates)
    return mixed
      ? "Agle 7 din mein koi expiry nahi hai."
      : "No earliest expiry falls within 7 days.";
  return mixed
    ? "Agle 7 din mein sabse pehli expiry: " + dates + "."
    : "Earliest expiry within 7 days: " + dates + ".";
}

/**
 * A request to approve, not a question about approving ("should I approve…", "approve karne
 * par kya bachega").
 */
function asksToApprove(text: string) {
  return (
    /^(?:(?:please|can you|could you|kindly|ok|just)\s+)*(?:approve|accept)\b|\bholds?\s+(?:ko\s+)?approve\s+(?:karo|kar\s*do|kar\s*dijiye|kijiye)|(?:मंज़?ूर|स्वीकृत)\s*(?:कर दो|करें|कर दीजिए)/i.test(
      text.trim(),
    ) &&
    !/\b(?:if|should|would|after|what|which|can i|could i|how|karne|toh|agar|kya|risk)\b|अगर|क्या/i.test(
      text,
    )
  );
}

/** Chat can't approve: says so, and first says when nothing is waiting. */
async function refuseApproval(mixed: boolean, results: unknown[]) {
  const holds = await holdsFor(results);
  if (!holds)
    return mixed
      ? "Queue nahi mili. Holds panel refresh kijiye."
      : "Couldn’t check the queue. Refresh the Holds panel.";
  const queue =
    holds.shift.waiting === 0
      ? mixed
        ? "Abhi koi hold pending nahi hai. "
        : "No hold is waiting right now. "
      : "";
  return (
    queue +
    (mixed
      ? "Chat se approve nahi kar sakta. Holds panel mein request dekh kar Approve button dabaiye."
      : "Chat is read-only. Review the request in the Holds panel and use the Approve button.")
  );
}

/** "AB negative kitna hai?": the count of each group a stock question names. */
async function countAnswer(question: string, mixed: boolean, results: unknown[]) {
  if (
    !/\b(?:kitn[aei]|how (?:much|many)|stock|left|bach[aei]|units?|count|available|have|hai|hain)\b|कितन|है/i.test(
      question,
    ) ||
    /\b(?:holds?|if|agar|update\w*|edit\w*|change\w*|set|add|reject\w*)\b|expir/i.test(question)
  )
    return undefined;
  const groups = new Set(
    [...question.matchAll(new RegExp(GROUP, "gi"))].map((found) => groupOf(found)),
  );
  if (!groups.size) return undefined;
  const stock = await stockFor(results);
  if (!stock)
    return mixed
      ? "Stock nahi mila. Table refresh kijiye."
      : "Stock unavailable. Refresh the table.";
  return stock.rows
    .filter((r) => groups.has(r.group))
    .map((r) => {
      const amount = r.units === 1 ? "1 unit" : `${r.units} units`;
      if (mixed)
        return `${r.group} ${r.units === 1 ? "ka" : "ke"} ${amount} stock mein ${r.units === 1 ? "hai" : "hain"}${r.held ? ` (${r.held} hold par)` : ""}.`;
      return `${r.group} has ${amount} in stock${r.held ? ` (${r.held} on hold)` : ""}.`;
    })
    .join(" ");
}

/**
 * A question and a request to approve in one message: "AB negative kitna hai? Aur ek hold
 * approve kar do." The question is answered first, then the approval is refused.
 */
async function mixedAnswer(
  question: string,
  mixed: boolean,
  results: unknown[],
  candidate: string,
) {
  const parts = question
    .split(/[?!;,।\n]+|\.(?=\s|$)|(?:^|\s)(?:and|also|then|aur|phir|और)(?=\s)/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const rest = parts.filter((part) => !asksToApprove(part));
  if (!rest.length || rest.length === parts.length) return undefined;
  const asked = rest.join(", ");
  const answer =
    (await staffReport(asked, mixed, results, candidate)) ??
    (await countAnswer(asked, mixed, results));
  return answer && `${answer}\n\n${await refuseApproval(mixed, results)}`;
}

/** Check report coverage against fresh receipts. A numeric match elsewhere on
 * the board is never evidence for a count of units expiring on a date. */
export async function staffReport(
  question: string,
  mixed: boolean,
  results: unknown[],
  candidate: string,
): Promise<string | undefined> {
  const both = await mixedAnswer(question, mixed, results, candidate);
  if (both) return both;
  const provenance =
    /hospital|requesting desk|अस्पताल|aspataal|hospital se/i.test(question) &&
    /sent|placed|last|latest|requested|bhej|pichhl|भेज|पिछल/i.test(question) &&
    !/decision|decided|approve|reject|[A-Z]{2,4}H-/i.test(question);
  if (provenance) {
    const holds = await holdsFor(results);
    if (!holds)
      return mixed
        ? "Holds nahi mile. Panel refresh kijiye."
        : "Couldn’t read holds. Refresh the panel.";
    const h = holds.latestRequest;
    if (!h) return mixed ? "Abhi tak koi hold nahi aaya hai." : "No hold has been placed yet.";
    const desk = h.requestingDesk
      ? mixed
        ? ` ${h.requestingDesk} se aaya tha.`
        : ` Requesting desk: ${h.requestingDesk}.`
      : "";
    return mixed
      ? `Holds mein request reference hai, hospital ka naam nahi. Aakhri hold ${h.reference}, request ${h.requestRef}.${desk}`
      : `Holds record the request reference, not the hospital. The last hold was ${h.reference}, request ${h.requestRef}.${desk}`;
  }
  const shift =
    results.some((r) => !!r && typeof r === "object" && "view" in r && r.view === "shift") ||
    /(?:summari[sz]e|summary|overview|handover|recap).*(?:today|shift|aaj)|(?:today|shift|aaj).*(?:summary|overview|handover|recap|haal)|आज.*(?:सारांश|सार)/i.test(
      question,
    );
  if (shift) {
    const [stock, holds] = await Promise.all([stockFor(results), holdsFor(results)]);
    if (!stock || !holds)
      return mixed
        ? "Poori report nahi mili. Stock aur Holds refresh kijiye."
        : "Shift report incomplete. Refresh stock and holds.";
    return shiftLines(stock, holds, mixed);
  }
  // "Do we have enough A+ for 4?" and "if I approve 3 units of B−, what happens?":
  // answered from the stock row by code, with the number, in the reply language.
  const quantity = await quantityAnswer(question, mixed, results);
  if (quantity) return quantity;
  // A translated question can be fluent but contain no board facts at all.
  if (
    /\b(?:sabse\s+(?:zya?da|jyada|zyaada)|highest|most|maximum)\b/i.test(question) &&
    /\b(?:group|stock|blood|type)\b/i.test(question) &&
    !/hold|expir|recent|edit|change|(?:AB|A|B|O)[+−-]/i.test(question)
  ) {
    const stock = await stockFor(results);
    if (stock?.most.length) {
      const leaders = stock.most;
      const count = stock.rows.find((r) => r.group === leaders[0])!.units;
      const names = new Intl.ListFormat("en").format(leaders);
      const amount = count === 1 ? "1 unit" : count + " units";
      const tied = leaders.length > 1;
      if (mixed)
        return (
          names.replace(" and ", " aur ") +
          " mein sabse zyada stock hai, " +
          amount +
          (tied ? " har group mein." : ".")
        );
      return names + (tied ? " have" : " has") + " the most, " + amount + (tied ? " each." : ".");
    }
  }
  // A decision request needs the real queue state even when the model
  // supplied only a generic read-only refusal. Leave simulations alone.
  if (asksToApprove(question)) return refuseApproval(mixed, results);
  const expiry = /expir|मियाद|एक्सपायरी/i.test(question);
  const weekly = /week|7\s*(?:days?|din|दिन)|hafte|hafta|हफ्त|सप्ताह|soon\b|hone wal/i.test(question);
  const claimsBatch =
    /\d+\s*(?:units?|bags?)\b[^.\n]{0,36}\b(?:will expire|expir(?:e|ing|es)\b)|\b(?:expiring|expires)\s*:?\s*\d+ units?/i.test(
      candidate,
    );
  const weeklyRead = results.some(
    (r) => !!r && typeof r === "object" && "view" in r && r.view === "week",
  );
  if (expiry && (weekly || claimsBatch || weeklyRead)) {
    const stock = await stockFor(results);
    return stock
      ? expiryLine(stock, mixed)
      : mixed
        ? "Stock nahi mila. Table refresh kijiye."
        : "Stock unavailable. Refresh the table.";
  }
}

const WORDS: Record<string, number> = {
  one: 1,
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
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
};
const GROUP = /\b(AB|A|B|O)\s*(?:([+−-])|\s(pos(?:itive)?|neg(?:ative)?)\b|(\+?ve|-ve)\b)/i;

/** The group a match of GROUP names, as the board writes it. */
function groupOf(g: RegExpExecArray) {
  const sign = g[2] ?? g[3] ?? g[4] ?? "";
  return g[1]!.toUpperCase() + (/^(?:[−-]|neg|-ve)/i.test(sign) ? "−" : "+");
}

/** The blood group and unit count a question names, if it names one of each. */
function groupAndUnits(question: string) {
  const g = GROUP.exec(question);
  if (!g) return undefined;
  const group = groupOf(g);
  const rest = question.slice(0, g.index) + " " + question.slice(g.index + g[0].length);
  const n =
    /\b(\d{1,3})\b/.exec(rest)?.[1] ??
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|ek|teen|chaar|char|paanch|panch)\b/i.exec(
      rest,
    )?.[1];
  if (!n) return undefined;
  const units = /^\d+$/.test(n) ? Number(n) : WORDS[n.toLowerCase()]!;
  return units > 0 ? { group, units } : undefined;
}

async function quantityAnswer(question: string, mixed: boolean, results: unknown[]) {
  if (holdPattern.test(question)) return undefined;
  const asked = groupAndUnits(question);
  if (!asked) return undefined;
  const approval =
    /\bapprov|\bmanzoor|मंज़?ूर/i.test(question) &&
    /\b(?:if|agar|suppose|what happens|what would|kya hoga|to kya|toh kya|karun|karein|karoon|karne par)\b/i.test(
      question,
    );
  const enough =
    /\b(?:enough|kaafi|kafi|sufficient|cover|poore|pure)\b/i.test(question) && !approval;
  if (!approval && !enough) return undefined;
  const stock = await stockFor(results);
  const row = stock?.rows.find((r) => r.group === asked.group);
  if (!row) return undefined;
  const { group } = row;
  const n = asked.units;
  const free = row.free;
  const units = (k: number) => (k === 1 ? "1 unit" : `${k} units`);
  // Free excludes units already on hold for other requests: said when there are some.
  const are = free === 1 ? "hai" : "hain";
  const onHold = row.held
    ? mixed
      ? ` free ${are} (${row.held} hold par)`
      : ` free (${row.held} on hold)`
    : mixed
      ? ` ${are}`
      : "";
  if (approval) {
    if (n > free)
      return mixed
        ? `${group} ke ${units(free)}${onHold}, to ${n} stock se ${n - free} zyada hai.`
        : `${group} has ${free}${onHold}, so ${n} is ${n - free} more than stock.`;
    return mixed
      ? `${group} ke ${units(free)}${onHold}, ${n} approve karne par ${free - n} ${free - n === 1 ? "bachega" : "bachenge"}.`
      : `${group} has ${free}${onHold}, so approving ${n} leaves ${free - n}.`;
  }
  if (free >= n)
    return mixed
      ? `Haan, ${group} ke ${units(free)}${onHold}, ${n} ke liye kaafi.`
      : `Yes, ${group} has ${units(free)}${onHold}, enough for ${n}.`;
  return mixed
    ? `Nahi, ${group} ke sirf ${units(free)}${onHold}, ${n} se ${n - free} kam.`
    : `No, ${group} has only ${units(free)}${onHold}, ${n - free} short of ${n}.`;
}

type Holds = Extract<Awaited<ReturnType<typeof readHolds>>, { ok: true }>;
async function holdsFor(results: unknown[]) {
  const result = results.find((r): r is Holds => !!r && typeof r === "object" && "shift" in r);
  if (result) return result;
  const fresh = await readHolds({});
  return fresh.ok ? fresh : undefined;
}
function shiftLines(stock: Stock, holds: Holds, mixed: boolean) {
  const describe = (groups: string[]) =>
    groups
      .map((g) => {
        const n = stock.rows.find((r) => r.group === g)!.units;
        return g + " " + n + (n === 1 ? " unit" : " units");
      })
      .join(", ") || (mixed ? "koi nahi" : "none");
  const refs = (list: string[]) => (list.length ? list.length + " (" + list.join(", ") + ")" : "0");
  const { waiting, approved, rejected } = holds.shift;
  return [
    mixed
      ? `Total ${stock.totalUnits} units hain. Sabse zyada ${describe(stock.most)}, sabse kam ${describe(stock.least)}.`
      : `Total ${stock.totalUnits} units. Highest: ${describe(stock.most)}. Lowest: ${describe(stock.least)}.`,
    (mixed ? "Kam ya khaali: " : "Low or empty: ") + describe(stock.lowOrEmpty) + ".",
    expiryLine(stock, mixed),
    mixed
      ? `Abhi ${waiting} pending hain. Aaj approved: ${refs(approved)}. Rejected: ${refs(rejected)}.`
      : `Waiting: ${waiting}. Approved today: ${refs(approved)}. Rejected today: ${refs(rejected)}.`,
  ].join("\n\n");
}
