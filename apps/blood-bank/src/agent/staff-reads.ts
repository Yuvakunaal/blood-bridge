import { formatGroup, normalizeBloodGroup, stockLevel } from "@bb/blood-rules";
import { formatRelative, formatDate, formatDateTime, daysUntil, STATUSES } from "@bb/ui";
import { bank } from "../bank.js";
import type { ApiHold, ApiStockRow } from "../bank/api.js";
import type { ActionDefinition } from "./stock-action.js";

const units = (n: number) => (n === 1 ? "1 unit" : n + " units");
const level = (n: number) => STATUSES[stockLevel(n)].label;
const holdLine = (h: ApiHold) =>
  `${h.reference} · ${formatGroup(h.group)} · ${units(h.units)} · ${h.status} · placed ${formatDateTime(h.createdAt)} · needed by ${formatDateTime(h.neededBy)}${h.decidedAt ? " · decided " + formatDateTime(h.decidedAt) : ""}`;

const bullets = (holds: ApiHold[]) => holds.map((h) => `- ${holdLine(h)}`).join("\n");

export async function listHolds(text: string) {
  const result = await bank.refreshHolds();
  if (!result.ok) return result.reason;
  const { pending, recent } = result;
  const today = formatDate(new Date());
  if (/last approved/i.test(text)) {
    const latest = recent.find((h) => h.status === "approved");
    return latest ? holdLine(latest) : "No approved holds in recent decisions.";
  }
  const ref = text.match(/NGH-[A-Z0-9]{6}/i)?.[0]?.toUpperCase();
  let holds = [...pending, ...recent];
  if (ref) holds = holds.filter((h) => h.reference === ref);
  else if (/today/i.test(text))
    holds = holds.filter(
      (h) =>
        formatDate(h.createdAt) === today || (h.decidedAt && formatDate(h.decidedAt) === today),
    );
  else if (/waiting|pending/i.test(text)) holds = pending;
  if (ref) return holds.length ? holdLine(holds[0]!) : "No matching hold on the board.";
  const askedToday = /today/i.test(text);
  if (!holds.length) return askedToday ? "No holds or decisions today." : "No holds waiting.";
  // Waiting first, then decisions, each under its own heading, so "No holds waiting"
  // never reads as if it covered the decisions listed after it.
  const waiting = holds.filter((h) => h.status === "pending");
  const decided = holds.filter((h) => h.status !== "pending");
  const sections = [
    waiting.length ? `**Waiting for approval:**\n${bullets(waiting)}` : "No holds waiting.",
  ];
  if (decided.length)
    sections.push(`**${askedToday ? "Decided today" : "Recent decisions"}:**\n${bullets(decided)}`);
  return sections.join("\n\n");
}

export async function holdAdvice(reference: string) {
  const [stock, holds] = await Promise.all([bank.refreshStock(), bank.refreshHolds()]);
  if (!holds.ok) return holds.reason;
  if (!stock.ok) return stock.reason;
  const h = holds.pending.find((h) => h.reference === reference.toUpperCase());
  if (!h) return "No matching pending hold. Pick a reference from the Holds panel.";
  const row = stock.rows.find((r) => r.group === h.group);
  if (!row || row.units < h.units)
    return "Stock is insufficient. Check the stock table and review the hold with staff.";
  const left = row.units - h.units;
  return `${holdLine(h)}. Approval would leave ${units(left)} of ${formatGroup(h.group)} (${level(left)}). Staff decide in the Holds panel.`;
}

export async function hindiStock(text: string) {
  const group = normalizeBloodGroup(
    text
      .replace(/पॉजिटिव|पॉज़िटिव/g, "positive")
      .replace(/नेगेटिव/g, "negative")
      .match(/\b(?:AB|A|B|O)\s*(?:positive|negative|pos|neg|[+−-])/i)?.[0],
  );
  if (!group.ok || /approve|reserve|change|set |delete|मंज़ूर|बदल|आरक्षित/i.test(text))
    return "मैं चैट से कोई बदलाव नहीं कर सकता। हिंदी में किसी रक्त समूह की उपलब्ध मात्रा पूछें।";
  const stock = await bank.refreshStock();
  const row = stock.ok && stock.rows.find((r) => r.group === group.group);
  if (!row) return "स्टॉक नहीं मिला। कृपया स्टॉक तालिका देखें।";
  const latest = new Date(Math.max(...stock.rows.map((r) => Date.parse(r.updatedAt))));
  // 24-hour time, as the English replies and the page use.
  const date = new Intl.DateTimeFormat("hi-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return `नॉर्थगेट में ${formatGroup(row.group)} की ${row.units} यूनिट उपलब्ध हैं। अंतिम अपडेट ${date.format(new Date(row.updatedAt))}। पूरी तालिका का नवीनतम अपडेट ${date.format(latest)}।`;
}

export function formatStock(rows: ApiStockRow[], text: string, now: Date) {
  const describe = (r: ApiStockRow) =>
    `${formatGroup(r.group)} · ${units(r.units)} · ${level(r.units)} · earliest expiry ${r.earliestExpiry ? formatDate(r.earliestExpiry) : "none"} · updated ${formatRelative(r.updatedAt, now)}`;

  const group = normalizeBloodGroup(
    text.match(/\b(?:AB|A|B|O)\s*(?:positive|negative|pos|neg|[+−-])/i)?.[0],
  );
  if (group.ok) {
    const row = rows.find((r) => r.group === group.group);
    return row ? describe(row) : "Check the stock board.";
  }
  const expiring = rows
    .filter((r) => r.units && r.earliestExpiry && daysUntil(r.earliestExpiry, now) >= 0)
    .sort((a, b) => a.earliestExpiry!.localeCompare(b.earliestExpiry!));
  // A heading, then one bullet per group, or "none": never an em dash.
  // An empty section says so in a sentence: "No groups are out of stock."
  const EMPTY: Record<string, string> = {
    "No units": "No groups are out of stock.",
    "Low stock": "No groups are low.",
  };
  const section = (heading: string, items: ApiStockRow[]) =>
    items.length
      ? `**${heading}:**\n${items.map((r) => `- ${describe(r)}`).join("\n")}`
      : (EMPTY[heading] ?? `**${heading}:** none.`);
  if (/soonest|earliest|first to expire/i.test(text))
    return section(
      "Use first",
      expiring.filter((r) => r.earliestExpiry === expiring[0]?.earliestExpiry),
    );
  const low =
    section(
      "No units",
      rows.filter((r) => !r.units),
    ) +
    "\n\n" +
    section(
      "Low stock",
      rows.filter((r) => stockLevel(r.units) === "low"),
    );
  if (/low|out of stock/i.test(text)) return low;
  const soon = section(
    "Use first within 7 days",
    expiring.filter((r) => daysUntil(r.earliestExpiry!, now) <= 7),
  );
  if (/expir|use.first/i.test(text)) return soon;
  if (/summary|overview/i.test(text)) return low + "\n\n" + soon;
  const table = rows.map((r) => `- ${describe(r)}`).join("\n");
  return `Here is Northgate’s red cell stock.\n\n${table}\n\n${soon}`;
}

export async function stockSummary(text: string) {
  const stock = await bank.refreshStock();
  if (!stock.ok) return stock.reason;
  if (!stock.rows.length) return "No stock rows available. Refresh the stock table.";
  const now = new Date();
  const latest = new Date(Math.max(...stock.rows.map((r) => Date.parse(r.updatedAt))));
  return (
    formatStock(stock.rows, text, now) +
    "\n\nLatest update across the whole table: " +
    formatDateTime(latest) +
    " (" +
    formatRelative(latest, now) +
    ")."
  );
}

// These reads are registered on the staff page only. No write tool is available there.
export const staffReads: ActionDefinition[] = [
  {
    name: "list_holds",
    description: "List pending and recent staff decisions.",
    run: () => listHolds(""),
  },
  {
    name: "stock_summary",
    description: "Show low, empty and use-first groups for the next seven days.",
    run: () => stockSummary("summary"),
  },
  {
    name: "hold_advice",
    description: "Show projected stock after a pending hold, without deciding it.",
    run: holdAdvice,
  },
].map(({ name, description, run }) => ({
  name,
  description,
  effect: "read",
  availability: "local-only",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    ...(name === "hold_advice"
      ? {
          required: ["reference"],
          properties: { reference: { type: "string", minLength: 10, maxLength: 10 } },
        }
      : { properties: {} }),
  },
  execute: async (args) => ({ summary: await run(String(args.reference ?? "")) }),
}));
