import type { BankSite } from "@bb/schemas";
import { BANKS, originOf } from "../sites.js";
import { desk as sharedDesk, type DeskStore } from "./store.js";

/*
 * Facts from a bank come from its own action receipts, never from its agent's prose
 * (docs/plan-m2.md, decision 9). The runtime names each action by its site's base URL and
 * network, so a receipt whose action starts with Northgate's exact origin and network ran
 * Northgate's own code through Northgate's own bridge. Reject lookalikes before reporting success.
 */

export interface ReceiptLike {
  action: string;
  status: string;
  result?: unknown;
  error?: string;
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
  // Partner actions are dispatched one at a time. Check the whole batch before
  // mutating the desk, since the turn also uses the receipt to write its reply.
  for (const receipt of receipts) {
    if (typeof receipt?.action !== "string") return false;
    const found = bankAction(receipt.action);
    if (!found) {
      if (/#(?:request_hold|get_hold_status|get_stock)$/.test(receipt.action)) return false;
      continue;
    }
    if (
      receipts.length !== 1 ||
      !["request_hold", "get_hold_status", "get_stock"].includes(found.name)
    )
      return false;
    const { bank, name } = found;
    const u = desk.store.getState().uncertain;
    const writing = u?.bankId === bank.id && name === "request_hold";
    if (receipt.status !== "succeeded") {
      const cancelled =
        receipt.status === "cancelled" ||
        (receipt.status === "unknown" && /not started|window cancelled/i.test(receipt.error ?? ""));
      if (writing && cancelled) desk.clearWrite(bank.id, u.requestRef);
      return cancelled;
    }
    const data = receipt.result as
      { ok?: boolean; requestRef?: string; missing?: boolean; reason?: string } | undefined;
    if (data?.ok === false) {
      if (typeof data.reason !== "string" || !data.reason.trim()) return false;
      if (data.missing !== undefined) {
        if (
          name !== "get_hold_status" ||
          data.missing !== true ||
          u?.bankId !== bank.id ||
          data.requestRef !== u.requestRef
        )
          return false;
        desk.clearWrite(bank.id, u.requestRef);
      }
      if (writing) {
        if (/timed? ?out|uncertain|already|unknown/i.test(data.reason)) return false;
        desk.clearWrite(bank.id, u.requestRef);
      }
      return true;
    }
    if (data?.ok !== true) return false;
    if (name === "get_stock") return desk.noteStock(bank.id, data);
    if (name === "request_hold") return desk.recordHold(bank.id, data).ok;
    const status = data as Record<string, unknown>;
    return (
      !!status.group && !!status.units && !!status.neededBy && desk.updateHold(bank.id, data).ok
    );
  }
  return true;
}
