import type { Refusal, StockResult } from "../bank/store.js";

/*
 * The bank's one shared read, get_stock. The page's own action and the bridge's shared
 * action use this same definition, so the network's instructions fit both. Both read the
 * bank's live stock from its API and D1 database.
 */

export interface ActionDefinition {
  name: string;
  description: string;
  effect: "read" | "write" | "irreversible";
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>, context?: { callerOrigin?: string }) => unknown;
  availability?: "bridge" | "local-only";
  callerOrigins?: string[];
  confirmsInWindow?: boolean;
}

export interface ActionRegistryLike {
  register(definition: ActionDefinition): unknown;
}

export interface StockActionOptions {
  read: (args: { group?: unknown }) => Promise<StockResult | Refusal>;
  /** The bank's own page, the link to give visitors. */
  page: string;
  /** Leave out unit IDs, which a calling site does not need. */
  withoutUnitIds?: boolean;
}

export const STOCK_DESCRIPTION =
  'Read this blood bank\'s live red cell stock: for each blood group the units in stock, the earliest expiry date and when staff last updated it, plus the bank\'s name, address and page link. Give a group, such as "O-" or "O neg", for that group only, or leave it out for all groups. Changes nothing. Call it before answering any question about stock.';

/** When staff last edited this stock, from the recorded edits only; null when none is. */
export function lastStaffUpdate(rows: { editedAt?: string | null }[]): string | null {
  const times = rows.map((r) => Date.parse(r.editedAt ?? "")).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

export function stockAction(options: StockActionOptions): ActionDefinition {
  return {
    name: "get_stock",
    description: STOCK_DESCRIPTION,
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        group: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description: "One blood group to read, as written. Leave out for all groups.",
        },
      },
    },
    execute: async (args) => {
      const result = await options.read({ group: args.group });
      if (!result.ok) return result;
      const rows = options.withoutUnitIds
        ? result.rows.map(({ unitIds: _ids, ...row }) => row)
        : result.rows;
      return {
        ...result,
        bank: { ...result.bank, page: options.page },
        rows,
        lastStaffUpdate: lastStaffUpdate(result.rows),
      };
    },
  };
}
