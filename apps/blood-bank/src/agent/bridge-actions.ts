import { BankSiteSchema } from "@bb/schemas";
import { createBankStore } from "../bank/store.js";
import { stockAction, type ActionRegistryLike } from "./stock-action.js";

/*
 * What this bank shares with other agent sites, through its action bridge
 * (agentify-website, references/linking.md, "Share reads").
 *
 * When Blood Bridge's assistant asks this bank, the bridge runs this file in a hidden
 * frame on the bank's own origin. The frame has no page, so it reads a fresh stock board
 * seeded from the bank's site file, as a fresh page would. Milestone 2 reads the bank's
 * Worker instead, so the bridge sees the same live stock as the page.
 *
 * Shared: get_stock only, a read, and only with the hospital desk's exact origin. Staff
 * actions are never shared. scripts/render-agent-files.mjs bundles this file per bank
 * into public/<bank>/bridge/bridge-actions.js, filling in the three values below.
 */

declare const __BANK_SITE__: unknown;
declare const __BANK_PAGE__: string;
declare const __CALLER_ORIGINS__: string[];

const site = BankSiteSchema.parse(__BANK_SITE__);
const board = createBankStore({ site, storage: null });

export const ACTIONS = [
  {
    ...stockAction({
      read: (args) => board.getStock(args),
      page: __BANK_PAGE__,
      withoutUnitIds: true,
    }),
    availability: "bridge" as const,
    callerOrigins: [...__CALLER_ORIGINS__],
  },
];

export function registerActions(actions: ActionRegistryLike): void {
  for (const definition of ACTIONS) actions.register(definition);
}
