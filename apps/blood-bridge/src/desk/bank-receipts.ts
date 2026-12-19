import type { BankSite } from "@bb/schemas";
import { BANKS, originOf } from "../sites.js";
import { desk as sharedDesk, type DeskStore } from "./store.js";

/*
 * Facts from a bank come from its own action receipts, never from its agent's prose
 * (docs/plan-m2.md, decision 9). The runtime names each action by its site's base URL and
 * network, so a receipt whose action starts with Northgate's exact origin and network ran
 * Northgate's own code through Northgate's own bridge. Anything else is ignored.
 */

export interface ReceiptLike {
  action: string;
  status: string;
  result?: unknown;
}

/** The bank whose bridge ran this action, and the action's name. */
export function bankAction(action: string): { bank: BankSite; name: string } | undefined {
  for (const bank of BANKS) {
    const prefix = `${originOf(bank)}/${encodeURIComponent(bank.networkName)}#`;
    if (action.startsWith(prefix)) return { bank, name: action.slice(prefix.length) };
  }
  return undefined;
}

/** Record what a bank's own stock and hold actions reported. Called with every completed receipt. */
export function observeBankReceipts(
  receipts: readonly ReceiptLike[],
  desk: DeskStore = sharedDesk,
) {
  for (const receipt of receipts) {
    if (receipt.status !== "succeeded") continue;
    const found = bankAction(receipt.action);
    if (!found) continue;
    const ok = (receipt.result as { ok?: unknown } | undefined)?.ok === true;
    if (!ok) continue;
    if (found.name === "get_stock") desk.noteStock(found.bank.id, receipt.result);
    else if (found.name === "request_hold") desk.recordHold(found.bank.id, receipt.result);
    else if (found.name === "get_hold_status") desk.updateHold(found.bank.id, receipt.result);
  }
}
