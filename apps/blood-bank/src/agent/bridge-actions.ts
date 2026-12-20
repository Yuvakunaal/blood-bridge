import { BankSiteSchema } from "@bb/schemas";
import { createBankApi } from "../bank/api.js";
import { createBankStore } from "../bank/store.js";
import { holdStatusAction, requestHoldAction } from "./hold-actions.js";
import { stockAction, type ActionRegistryLike } from "./stock-action.js";

/*
 * What this bank shares with other agent sites, through its action bridge
 * (agentify-website, references/linking.md, "Share reads" and "Share writes").
 *
 * When Blood Bridge's assistant asks this bank, the bridge runs this file on the bank's
 * own origin: reads in a hidden frame, writes in the bank's own window. It has no page,
 * so it reads the bank's live stock from the bank's own API, the same D1 database the
 * staff page shows.
 *
 * Shared: get_stock and get_hold_status (reads) and request_hold (a write), only with the
 * hospital desk's exact origin. Staff actions are never shared.
 * scripts/render-agent-files.mjs bundles this file per bank into
 * public/<bank>/bridge/bridge-actions.js, filling in the three values below.
 */

declare const __BANK_SITE__: unknown;
declare const __BANK_PAGE__: string;
declare const __CALLER_ORIGINS__: string[];

const site = BankSiteSchema.parse(__BANK_SITE__);

/**
 * The API on this origin, relative to this module (bridge/), so a preview deployment
 * reads its own database. Outside a browser, as in tests, the bank's own page.
 */
export const API_BASE = /^https?:$/.test(new URL(import.meta.url).protocol)
  ? new URL(/* @vite-ignore */ "../api/", import.meta.url)
  : new URL("api/", __BANK_PAGE__);

const api = createBankApi({ base: API_BASE, shortName: site.shortName });
const board = createBankStore({ site, api });

export const ACTIONS = [
  {
    ...stockAction({
      read: (args) => board.getStock(args, true),
      page: __BANK_PAGE__,
      withoutUnitIds: true,
    }),
    availability: "bridge" as const,
    callerOrigins: [...__CALLER_ORIGINS__],
  },
  requestHoldAction({
    api,
    callers: __CALLER_ORIGINS__,
    siteName: site.name,
    accent: site.accent,
    shortName: site.shortName,
  }),
  holdStatusAction({
    api,
    holdPrefix: site.holdPrefix,
    callers: __CALLER_ORIGINS__,
    shortName: site.shortName,
  }),
];

export function registerActions(actions: ActionRegistryLike): void {
  for (const definition of ACTIONS) actions.register(definition);
}
