import { normalizeBloodGroup } from "@bb/blood-rules";
import type { BankSite } from "@bb/schemas";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ApiHold, ApiStock, ApiStockRow, Answer, BankApi } from "./api.js";

/*
 * A blood bank's stock board and holds inbox, read from the bank's own API and D1
 * database (milestone 2). Framework-free, so the page and the bank's site actions share
 * one instance. The page refreshes it on a timer, when the tab comes back, and when the
 * bank's hold window says a hold was placed.
 */

export interface BankInfo {
  id: string;
  name: string;
  address: string;
  travelMinutes: number;
}

export interface BankState {
  status: "loading" | "ready" | "error";
  /** Why the stock could not be read, said for staff. */
  error: string | null;
  stockVersion: number;
  readAt: string | null;
  rows: ApiStockRow[];
  pending: ApiHold[];
  recent: ApiHold[];
  holdsError: string | null;
  /** Groups whose figures changed in the last read, with when: a short highlight. */
  changed: Partial<Record<string, number>>;
}

/** A stock row as the bank's actions return it: no pending-hold count. */
export type StockRowOut = Omit<ApiStockRow, "held">;

export interface StockResult {
  ok: true;
  bank: BankInfo;
  stockVersion: number;
  readAt: string;
  rows: StockRowOut[];
}

export interface Refusal {
  ok: false;
  reason: string;
  field?: string;
}

export interface BankStoreOptions {
  site: BankSite;
  api: BankApi;
  now?: () => Date;
}

/** Tells the bank's open pages that holds changed. The hold window and staff decisions post to it. */
export const BANK_CHANNEL = "blood-bank-holds";

export function createBankStore({ site, api, now = () => new Date() }: BankStoreOptions) {
  const store: StoreApi<BankState> = createStore<BankState>()(() => ({
    status: "loading",
    error: null,
    stockVersion: 0,
    readAt: null,
    rows: [],
    pending: [],
    recent: [],
    holdsError: null,
    changed: {},
  }));

  /** This page's own end of the channel while it watches. A channel never hears itself. */
  let channel: BroadcastChannel | null = null;

  const info: BankInfo = {
    id: site.id,
    name: site.name,
    address: site.address,
    travelMinutes: site.travelMinutes,
  };

  /** Put a stock answer on the board, marking the groups whose figures changed. */
  const applyStock = (stock: ApiStock) => {
    const before = new Map(store.getState().rows.map((r) => [r.group, r]));
    const at = now().getTime();
    const changed: BankState["changed"] = {};
    for (const row of stock.rows) {
      const old = before.get(row.group);
      if (
        old &&
        (old.units !== row.units ||
          old.earliestExpiry !== row.earliestExpiry ||
          old.held !== row.held)
      )
        changed[row.group] = at;
    }
    store.setState({
      status: "ready",
      error: null,
      stockVersion: stock.stockVersion,
      readAt: stock.readAt,
      rows: stock.rows,
      changed: { ...store.getState().changed, ...changed },
    });
  };

  async function refreshStock(): Promise<Answer<ApiStock>> {
    const stock = await api.stock();
    if (stock.ok) applyStock(stock);
    else
      store.setState((s) => ({
        // A board already on screen stays, with the error beside it.
        status: s.rows.length ? "ready" : "error",
        error: stock.reason,
      }));
    return stock;
  }

  async function refreshHolds() {
    const holds = await api.holds();
    if (holds.ok)
      store.setState({ pending: holds.pending, recent: holds.recent, holdsError: null });
    else store.setState({ holdsError: holds.reason });
    return holds;
  }

  const refresh = async () => {
    await Promise.all([refreshStock(), refreshHolds()]);
  };

  return {
    store,
    info,
    refresh,
    refreshStock,
    refreshHolds,
    refill: api.refill,
    stockEdits: api.stockEdits,
    holdHistory: api.holdHistory,

    /** Stock for every group, or for one group written any way people write it. Read live. */
    async getStock(
      args: { group?: unknown } = {},
      availableOnly = false,
    ): Promise<StockResult | Refusal> {
      let group: string | undefined;
      if (args.group !== undefined && args.group !== null && args.group !== "") {
        const normalized = normalizeBloodGroup(args.group);
        if (!normalized.ok)
          return {
            ok: false,
            reason: `${normalized.reason} ${normalized.question}`,
            field: "group",
          };
        group = normalized.group;
      }
      const stock = await refreshStock();
      if (!stock.ok) return { ok: false, reason: stock.reason };
      return {
        ok: true,
        bank: { ...info },
        stockVersion: stock.stockVersion,
        readAt: stock.readAt,
        rows: stock.rows
          .filter((row) => !group || row.group === group)
          .map(({ held, ...row }) =>
            availableOnly ? { ...row, units: Math.max(0, row.units - held) } : row,
          ),
      };
    },

    /** A staff edit of one group's units and earliest expiry. */
    async editStock(group: string, change: { units: number; earliestExpiry: string | null }) {
      const { stockVersion } = store.getState();
      const saved = await api.editStock(group, {
        ...change,
        ...(stockVersion ? { expectedVersion: stockVersion } : {}),
      });
      if (saved.ok) applyStock(saved);
      return saved;
    },

    /** Staff approve a pending hold: the server takes its units in one step. */
    async approveHold(reference: string) {
      const approved = await api.approveHold(reference);
      if (approved.ok) channel?.postMessage("changed");
      if (approved.ok) applyStock(approved.stock);
      await refreshHolds();
      if (!approved.ok) await refreshStock();
      return approved;
    },

    /** Staff reject a pending hold with a reason. Its units are free again; stock is unchanged. */
    async rejectHold(reference: string, reason: string) {
      const rejected = await api.rejectHold(reference, reason);
      if (rejected.ok) channel?.postMessage("changed");
      await refresh();
      return rejected;
    },

    /**
     * Keep the board current while the page is open: every 15 s when the tab is visible,
     * when it becomes visible or gets focus again (two windows side by side are both
     * visible), and at once when the hold window or another tab of this bank says a hold
     * changed. Two tabs in view side by side get no focus or visibility event.
     */
    watch(): () => void {
      void refresh();
      const timer = setInterval(() => {
        if (typeof document === "undefined" || document.visibilityState === "visible")
          void refresh();
      }, 15_000);
      const onVisible = () => {
        if (document.visibilityState === "visible") void refresh();
      };
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("focus", onVisible);
      const heard =
        typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(BANK_CHANNEL);
      if (heard) heard.onmessage = () => void refresh();
      channel = heard;
      return () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", onVisible);
        window.removeEventListener("focus", onVisible);
        heard?.close();
        if (channel === heard) channel = null;
      };
    },
  };
}

export type BankStore = ReturnType<typeof createBankStore>;
