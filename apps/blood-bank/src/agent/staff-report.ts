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

/** Check report coverage against fresh receipts. A numeric match elsewhere on
 * the board is never evidence for a count of units expiring on a date. */
export async function staffReport(
  question: string,
  mixed: boolean,
  results: unknown[],
  candidate: string,
) {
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
