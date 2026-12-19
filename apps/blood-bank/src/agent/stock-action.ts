import type { Refusal, StockResult } from "../bank/store.js";

/*
 * The bank's one shared read, get_stock. The page's own action and the bridge's shared
 * action use this same definition, so the network's instructions fit both.
 */

export interface ActionDefinition {
  name: string;
  description: string;
  effect: "read" | "write" | "irreversible";
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => unknown;
  availability?: "bridge";
  callerOrigins?: string[];
}

export interface ActionRegistryLike {
  register(definition: ActionDefinition): unknown;
}

export interface StockActionOptions {
  read: (args: { group?: unknown }) => StockResult | Refusal;
  /** The bank's own page, the link to give visitors. */
  page: string;
  /** Leave out unit IDs, which a calling site does not need. */
  withoutUnitIds?: boolean;
}

export const STOCK_DESCRIPTION =
  'Read this blood bank\'s red cell stock: for each blood group the units in stock, the earliest expiry date and when the stock was last updated, plus the bank\'s name, address and page link. Give a group, such as "O-" or "O neg", for that group only, or leave it out for all groups. Changes nothing. Call it before answering any question about stock.';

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
    execute: (args) => {
      const result = options.read({ group: args.group });
      if (!result.ok) return result;
      const rows = options.withoutUnitIds
        ? result.rows.map(({ unitIds: _ids, ...row }) => row)
        : result.rows;
      return { ...result, bank: { ...result.bank, page: options.page }, rows };
    },
  };
}
