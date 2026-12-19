import { staffReads } from "./staff-reads.js";
import { bank } from "../bank.js";
import { BANK, originOf } from "../sites.js";
import { stockAction, type ActionRegistryLike } from "./stock-action.js";

/*
 * The bank page's site actions. The runtime loads the built site-actions.js through the
 * manifest's actions.module. It wraps the stock board the page itself shows.
 */

export const ACTIONS = [
  stockAction({ read: (args) => bank.getStock(args), page: `${originOf(BANK)}/` }),
  ...staffReads,
];

export const AGENT_TOOLS = ACTIONS.map((a) => a.name);

export function registerActions(actions: ActionRegistryLike): void {
  for (const definition of ACTIONS) actions.register(definition);
}
