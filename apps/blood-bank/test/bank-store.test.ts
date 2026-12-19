import { BLOOD_GROUPS } from "@bb/blood-rules";
import { BankSiteSchema, StockRowSchema } from "@bb/schemas";
import { describe, expect, it } from "vitest";
import northgateJson from "../../../sites/northgate.json";
import { createBankStore, seedStock, type SessionStorageLike } from "../src/bank/store.js";

const NORTHGATE = BankSiteSchema.parse(northgateJson);
const NOW = new Date("2026-12-18T08:00:00Z");

function memoryStorage(): SessionStorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe("seed stock", () => {
  const rows = seedStock(NORTHGATE, NOW);

  it("has one valid row per standard group, in table order", () => {
    expect(rows.map((r) => r.group)).toEqual([...BLOOD_GROUPS]);
    for (const row of rows) expect(StockRowSchema.safeParse(row).success).toBe(true);
  });

  it("takes counts from sites/northgate.json and times relative to now", () => {
    expect(rows[0]).toMatchObject({
      group: "O-",
      units: 6,
      earliestExpiry: "2026-12-27",
      updatedAt: "2026-12-18T07:56:00.000Z",
    });
    expect(rows.find((r) => r.group === "B-")).toMatchObject({
      units: 2,
      updatedAt: "2026-12-18T07:49:00.000Z",
    });
  });

  it("gives every unit a unique, realistic ID", () => {
    expect(rows[0]!.unitIds).toEqual([
      "NGB-ON-4000",
      "NGB-ON-4001",
      "NGB-ON-4002",
      "NGB-ON-4003",
      "NGB-ON-4004",
      "NGB-ON-4005",
    ]);
    const all = rows.flatMap((r) => r.unitIds);
    expect(all).toHaveLength(rows.reduce((sum, r) => sum + r.units, 0));
    expect(new Set(all).size).toBe(all.length);
  });

  it("is the same every time for the same start time", () => {
    expect(seedStock(NORTHGATE, NOW)).toEqual(rows);
  });

  it("a group with no units has no expiry", () => {
    const site = {
      ...NORTHGATE,
      seed: {
        stock: NORTHGATE.seed.stock.map((r) => (r.group === "AB-" ? { ...r, units: 0 } : r)),
      },
    };
    expect(seedStock(site, NOW).find((r) => r.group === "AB-")).toMatchObject({
      units: 0,
      earliestExpiry: null,
      unitIds: [],
    });
  });
});

describe("reading stock", () => {
  it("returns every group with the bank's details and a stock version", () => {
    const bank = createBankStore({ site: NORTHGATE, now: () => NOW, storage: null });
    const stock = bank.getStock();
    expect(stock).toMatchObject({
      ok: true,
      bank: { id: "northgate", name: "Northgate Blood Centre", travelMinutes: 35 },
      stockVersion: 1,
      readAt: NOW.toISOString(),
    });
    expect(stock.ok && stock.rows).toHaveLength(8);
  });

  it.each(["O neg", "O-", "o−", "O negative"])("filters to one group written as %j", (group) => {
    const bank = createBankStore({ site: NORTHGATE, now: () => NOW, storage: null });
    const stock = bank.getStock({ group });
    expect(stock.ok && stock.rows.map((r) => r.group)).toEqual(["O-"]);
  });

  it("refuses a group it cannot read", () => {
    const bank = createBankStore({ site: NORTHGATE, now: () => NOW, storage: null });
    expect(bank.getStock({ group: "C+" })).toMatchObject({ ok: false, field: "group" });
  });

  it("returns copies: changing a result does not change the board", () => {
    const bank = createBankStore({ site: NORTHGATE, now: () => NOW, storage: null });
    const stock = bank.getStock();
    if (stock.ok) stock.rows[0]!.units = 999;
    const again = bank.getStock();
    expect(again.ok && again.rows[0]!.units).toBe(6);
  });
});

describe("keeping stock for the session", () => {
  it("rebases sample stock ages on every page load", () => {
    const storage = memoryStorage();
    createBankStore({ site: NORTHGATE, now: () => NOW, storage });
    expect(storage.data.has("bb:bank:northgate:stock:v1")).toBe(true);
    const later = new Date(NOW.getTime() + 180 * 60_000);
    const reloaded = createBankStore({ site: NORTHGATE, now: () => later, storage }).getStock();
    expect(reloaded.ok && reloaded.rows).toEqual(seedStock(NORTHGATE, later));
  });

  it("saves changes to the board", () => {
    const storage = memoryStorage();
    const bank = createBankStore({ site: NORTHGATE, now: () => NOW, storage });
    bank.store.setState((s) => ({ stockVersion: s.stockVersion + 1 }));
    expect(JSON.parse(storage.data.get("bb:bank:northgate:stock:v1")!).stockVersion).toBe(2);
  });

  it("re-seeds when the saved data is broken or not valid", () => {
    for (const bad of ["not json", JSON.stringify({ stockVersion: 1, rows: [] })]) {
      const storage = memoryStorage();
      storage.data.set("bb:bank:northgate:stock:v1", bad);
      const stock = createBankStore({ site: NORTHGATE, now: () => NOW, storage }).getStock();
      expect(stock.ok && stock.rows).toHaveLength(8);
    }
  });

  it("still works when storage is blocked", () => {
    const blocked: SessionStorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(
      createBankStore({ site: NORTHGATE, now: () => NOW, storage: blocked }).getStock().ok,
    ).toBe(true);
  });

  it("each bank keeps its own stock", () => {
    const storage = memoryStorage();
    createBankStore({ site: NORTHGATE, now: () => NOW, storage });
    createBankStore({
      site: { ...NORTHGATE, id: "riverside", unitPrefix: "RVB" },
      now: () => NOW,
      storage,
    });
    expect([...storage.data.keys()].sort()).toEqual([
      "bb:bank:northgate:stock:v1",
      "bb:bank:riverside:stock:v1",
    ]);
  });
});
