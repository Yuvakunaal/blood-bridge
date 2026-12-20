import { formatDate } from "@bb/ui";
import { readStock } from "./staff-reads.js";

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
