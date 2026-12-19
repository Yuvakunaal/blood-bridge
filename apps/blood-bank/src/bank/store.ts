import { BLOOD_GROUPS, normalizeBloodGroup, type BloodGroup } from "@bb/blood-rules";
import { StockRowSchema, type BankSite, type StockRow } from "@bb/schemas";
import { z } from "zod";
import { createStore, type StoreApi } from "zustand/vanilla";

/*
 * A blood bank's stock board. Framework-free, so the page and the bank's site actions
 * share one instance. In milestone 1 the stock is seeded from sites/<bank>.json and kept
 * for the tab's session; milestone 2 moves it to the bank's own Worker and D1 database.
 */

export interface BankState {
  stockVersion: number;
  rows: StockRow[];
}

export interface BankInfo {
  id: string;
  name: string;
  address: string;
  travelMinutes: number;
}

export interface StockResult {
  ok: true;
  bank: BankInfo;
  stockVersion: number;
  /** When this answer was read, ISO date-time. */
  readAt: string;
  rows: StockRow[];
}

export interface Refusal {
  ok: false;
  reason: string;
  field?: string;
}

/** Only what a session store needs, so tests can pass a plain object. */
export type SessionStorageLike = Pick<Storage, "getItem" | "setItem">;

export interface BankStoreOptions {
  site: BankSite;
  now?: () => Date;
  /** Where the stock is kept for the session. Defaults to sessionStorage when there is one. */
  storage?: SessionStorageLike | null;
}

export interface BankStore {
  store: StoreApi<BankState>;
  info: BankInfo;
  /** Stock for every group, or for one group written any way people write it. */
  getStock(args?: { group?: unknown }): StockResult | Refusal;
}

const SavedStateSchema = z.strictObject({
  stockVersion: z.int().min(1),
  rows: z.array(StockRowSchema).length(BLOOD_GROUPS.length),
});

/** "O-" -> "ON", "AB+" -> "ABP": the group part of a sample unit ID. */
function groupCode(group: BloodGroup): string {
  return group.slice(0, -1) + (group.endsWith("+") ? "P" : "N");
}

/** Build the seed stock, with times relative to `at`. Deterministic for a given `at`. */
export function seedStock(site: BankSite, at: Date): StockRow[] {
  const byGroup = new Map(site.seed.stock.map((row) => [row.group, row]));
  return BLOOD_GROUPS.map((group, groupIndex) => {
    const seed = byGroup.get(group)!;
    const expiry = new Date(at.getTime() + seed.expiresInDays * 86_400_000);
    return {
      group,
      units: seed.units,
      earliestExpiry: seed.units > 0 ? expiry.toISOString().slice(0, 10) : null,
      updatedAt: new Date(at.getTime() - seed.updatedMinutesAgo * 60_000).toISOString(),
      unitIds: Array.from(
        { length: seed.units },
        (_, i) =>
          `${site.unitPrefix}-${groupCode(group)}-${String(4000 + groupIndex * 100 + i).padStart(4, "0")}`,
      ),
    };
  });
}

function defaultStorage(): SessionStorageLike | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function createBankStore(options: BankStoreOptions): BankStore {
  const { site } = options;
  const now = options.now ?? (() => new Date());
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const key = `bb:bank:${site.id}:stock:v1`;

  const load = (): BankState => {
    try {
      const saved = storage?.getItem(key);
      if (saved) {
        const parsed = SavedStateSchema.safeParse(JSON.parse(saved));
        // The seed configuration owns relative update and expiry offsets.
        // Only restore absolute timestamps for a subsequently edited board.
        if (parsed.success && parsed.data.stockVersion > 1) return parsed.data;
      }
    } catch {
      // A broken or blocked store falls back to fresh seed data.
    }
    return { stockVersion: 1, rows: seedStock(site, now()) };
  };

  const store = createStore<BankState>()(load);
  const save = (state: BankState) => {
    try {
      storage?.setItem(key, JSON.stringify(state));
    } catch {
      // Full or blocked storage: the stock still works for this page.
    }
  };
  save(store.getState());
  store.subscribe(save);

  const info: BankInfo = {
    id: site.id,
    name: site.name,
    address: site.address,
    travelMinutes: site.travelMinutes,
  };

  return {
    store,
    info,
    getStock(args = {}) {
      const state = store.getState();
      let rows = state.rows;
      if (args.group !== undefined && args.group !== null && args.group !== "") {
        const normalized = normalizeBloodGroup(args.group);
        if (!normalized.ok) {
          return {
            ok: false,
            reason: `${normalized.reason} ${normalized.question}`,
            field: "group",
          };
        }
        rows = rows.filter((row) => row.group === normalized.group);
      }
      return {
        ok: true,
        bank: { ...info },
        stockVersion: state.stockVersion,
        readAt: now().toISOString(),
        rows: structuredClone(rows),
      };
    },
  };
}
