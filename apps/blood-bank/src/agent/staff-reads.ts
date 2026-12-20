import { BANK, holdPattern } from "../sites.js";
import { approvalFacts, stockFacts, holdReport, local, period, day } from "./board-facts.js";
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
  const ref = text.match(holdPattern)?.[0]?.toUpperCase();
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
  return `Here is ${BANK.shortName}’s red cell stock.\n\n${table}\n\n${soon}`;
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

// Staff actions expose only the fields needed to answer board questions.
export async function readStock(args: Record<string, unknown>) {
  const stock = await bank.refreshStock();
  return stock.ok
    ? {
        view: args.view,
        ...stockFacts(
          stock.rows,
          stock.readAt,
          typeof args.requested === "number" ? args.requested : undefined,
        ),
      }
    : stock;
}
export async function readHolds(args: Record<string, unknown>) {
  const holds = await bank.holdHistory();
  return holds.ok ? holdReport([...holds.pending, ...holds.recent], args) : holds;
}
async function readEdits(args: Record<string, unknown>) {
  const result = await bank.stockEdits();
  if (!result.ok) return result;
  const now = new Date(),
    date = period(args.day, now);
  const edits = result.edits
    .map((e) => ({
      ...e,
      at: local(e.at),
      bloodGroup: e.bloodGroup.replace("-", "−"),
      change: e.previousUnits === null ? null : e.units - e.previousUnits,
    }))
    .filter((e) => !date || e.at?.startsWith(date));
  return { ok: true, today: day(now), count: edits.length, edits };
}

async function projection(reference: string) {
  const [stock, holds] = await Promise.all([bank.refreshStock(), bank.refreshHolds()]);
  if (!stock.ok) return stock;
  if (!holds.ok) return holds;
  const hold = holds.pending.find((h) => h.reference === reference.toUpperCase());
  if (!hold) return { ok: false, reason: "No matching pending hold. Check the Holds panel." };
  const row = stock.rows.find((r) => r.group === hold.group);
  if (!row) return { ok: false, reason: "Group missing from stock." };
  return approvalFacts(row, hold, stock.readAt);
}

const dayFilter = {
  type: "string",
  enum: ["today", "yesterday"],
  description: "Kolkata calendar day. Omit for all dates.",
};
function read(
  name: string,
  description: string,
  properties: Record<string, unknown>,
  execute: ActionDefinition["execute"],
  required: string[] = [],
): ActionDefinition {
  return {
    name,
    description,
    effect: "read",
    availability: "local-only",
    inputSchema: { type: "object", additionalProperties: false, properties, required },
    execute,
  };
}

export const staffReads: ActionDefinition[] = [
  read(
    "list_holds",
    "All hold lines, newest placement first. Count placements by default. For approvals or rejections select event decision to filter by decision date, newest decision first (excludes expiry). Times in IST. Pending means waiting. Before refusing to approve, check shift.waiting and say if none are waiting. For hospital or desk questions use only the recorded desk. If no hospital, say “Holds record the request reference, not the hospital.” Include both latestRequest.reference and latestRequest.requestRef for the latest request. Translate when appropriate.",
    {
      day: dayFilter,
      event: { type: "string", enum: ["placement", "decision"] },
      status: { type: "string", enum: ["pending", "approved", "rejected", "expired"] },
      group: { type: "string", description: "One group, e.g. A+ or O-." },
    },
    readHolds,
  ),
  read(
    "stock_summary",
    "Live red cells by group with ties, totals, first expiry, manual edit and update times in IST. Units include pending holds. Free excludes them. For enough or shortfall pass requested units. For expiry questions set view to week and list every weekExpiries entry. Only earliest dates are known. Never say how many units expire. For a daily overview select shift and call list_holds for waiting and today’s decision references.",
    {
      view: { type: "string", enum: ["stock", "week", "shift"] },
      requested: { type: "integer", minimum: 1, maximum: 999 },
    },
    readStock,
  ),
  read(
    "stock_edits",
    "Manual stock edits in IST, newest first. Includes previous and new counts. For shift summaries also read stock and hold decisions.",
    { day: dayFilter },
    readEdits,
  ),
  read(
    "hold_advice",
    `Simulate one pending ${BANK.holdPrefix}- approval. Report remaining units and status, flag shortfalls or competing holds. If checkExpiry, verify dates against needed-by. Staff decide using Approve or Reject in the Holds panel.`,
    {
      reference: {
        type: "string",
        minLength: BANK.holdPrefix.length + 7,
        maxLength: BANK.holdPrefix.length + 7,
      },
    },
    (args) => projection(String(args.reference)),
    ["reference"],
  ),
];
