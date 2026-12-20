import { BankSiteSchema } from "@bb/schemas";
import { describe, expect, it } from "vitest";
import northgateJson from "../../../sites/northgate.json";
import { createBankApi } from "../src/bank/api.js";
import { createBankStore } from "../src/bank/store.js";
import { apiFetch } from "./api-fetch.js";

const UNREACHABLE = "Couldn't reach Northgate's stock service. Check the connection and try again.";
const NORTHGATE = BankSiteSchema.parse(northgateJson);
const NOW = new Date("2026-12-18T08:00:00Z");
const BASE = "http://localhost:8081/api/";

function board(fetch: typeof globalThis.fetch) {
  return createBankStore({
    site: NORTHGATE,
    api: createBankApi({ shortName: "Northgate", base: BASE, fetch, retryDelayMs: 0 }),
    now: () => NOW,
  });
}

describe("the stock board reads the bank's database", () => {
  it("returns every group live, with the bank's details and stock version", async () => {
    const bank = board(apiFetch({ now: () => NOW }).fetch);
    const stock = await bank.getStock();
    expect(stock).toMatchObject({
      ok: true,
      bank: { id: "northgate", name: "Northgate Blood Centre", travelMinutes: 35 },
      stockVersion: 1,
      readAt: NOW.toISOString(),
    });
    expect(stock.ok && stock.rows).toHaveLength(8);
    expect(stock.ok && stock.rows[0]).toEqual({
      group: "O-",
      units: 6,
      earliestExpiry: "2026-12-27",
      updatedAt: "2026-12-18T07:56:00.000Z",
      unitIds: [
        "NGB-ON-4000",
        "NGB-ON-4001",
        "NGB-ON-4002",
        "NGB-ON-4003",
        "NGB-ON-4004",
        "NGB-ON-4005",
      ],
      // The sample's rows age by themselves; no staff edit is recorded.
      editedAt: null,
    });
    expect(bank.store.getState()).toMatchObject({ status: "ready", stockVersion: 1 });
  });

  it("records a staff edit's time on that group only (8)", async () => {
    const api = apiFetch({ now: () => NOW });
    const res = await api.fetch(BASE + "stock/B-", {
      method: "PUT",
      headers: { "content-type": "application/json", origin: "http://localhost:8081" },
      body: JSON.stringify({ units: 3, earliestExpiry: "2026-12-28", expectedVersion: 1 }),
    });
    expect(res.ok).toBe(true);
    const stock = await board(api.fetch).getStock();
    const rows = stock.ok ? stock.rows : [];
    expect(rows.find((r) => r.group === "B-")?.editedAt).toBe(NOW.toISOString());
    expect(rows.filter((r) => r.editedAt).map((r) => r.group)).toEqual(["B-"]);
  });

  it.each(["O neg", "O-", "o−", "O negative"])(
    "filters to one group written as %j",
    async (group) => {
      const stock = await board(apiFetch({ now: () => NOW }).fetch).getStock({ group });
      expect(stock.ok && stock.rows.map((r) => r.group)).toEqual(["O-"]);
    },
  );

  it("refuses a group it cannot read, without asking the server", async () => {
    const api = apiFetch({ now: () => NOW });
    expect(await board(api.fetch).getStock({ group: "C+" })).toMatchObject({
      ok: false,
      field: "group",
    });
    expect(api.calls).toEqual([]);
  });

  it("saves a staff edit with the stock version it was shown, and marks the row changed", async () => {
    const api = apiFetch({ now: () => NOW });
    const bank = board(api.fetch);
    await bank.refresh();
    const saved = await bank.editStock("O-", { units: 8, earliestExpiry: "2026-12-30" });
    expect(saved.ok).toBe(true);
    expect(api.calls.at(-1)).toEqual({
      method: "PUT",
      path: "/api/stock/O-",
      body: { units: 8, earliestExpiry: "2026-12-30", expectedVersion: 1 },
    });
    const state = bank.store.getState();
    expect(state.stockVersion).toBe(2);
    expect(state.rows[0]).toMatchObject({ units: 8, earliestExpiry: "2026-12-30" });
    expect(Object.keys(state.changed)).toEqual(["O-"]);
  });

  it("keeps the board on screen and shows the reason when the server can't be reached", async () => {
    const api = apiFetch({ now: () => NOW });
    let down = false;
    const bank = board((input, init) =>
      down ? Promise.reject(new TypeError("Failed to fetch")) : api.fetch(input, init),
    );
    await bank.refresh();
    down = true;
    expect(await bank.getStock()).toEqual({ ok: false, reason: UNREACHABLE });
    expect(bank.store.getState()).toMatchObject({
      status: "ready",
      error: UNREACHABLE,
    });
    expect(bank.store.getState().rows).toHaveLength(8);
  });

  it("says the stock isn't loaded when the first read fails, with the HTTP status for a broken API", async () => {
    const bank = board(async () => new Response("<html>Not found</html>", { status: 404 }));
    await bank.refresh();
    expect(bank.store.getState()).toMatchObject({
      status: "error",
      error: `${UNREACHABLE} (HTTP 404)`,
    });
  });
});

describe("a failed read is retried once, a write never", () => {
  it("retries a stock read once after a dropped connection or a server error", async () => {
    const api = apiFetch({ now: () => NOW });
    for (const failure of [
      () => Promise.reject(new TypeError("Failed to fetch")),
      async () => new Response(JSON.stringify({ ok: false, reason: "cold" }), { status: 503 }),
    ]) {
      let calls = 0;
      const bank = board((input, init) => (++calls === 1 ? failure() : api.fetch(input, init)));
      expect((await bank.getStock()).ok).toBe(true);
      expect(calls).toBe(2);
    }
  });

  it("gives up after the retry, with the reason", async () => {
    let calls = 0;
    const bank = board(() => {
      calls++;
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    expect(await bank.getStock()).toEqual({ ok: false, reason: UNREACHABLE });
    expect(calls).toBe(2);
  });

  it("never sends a write twice", async () => {
    let calls = 0;
    const client = createBankApi({
      shortName: "Northgate",
      base: BASE,
      retryDelayMs: 0,
      fetch: () => {
        calls++;
        return Promise.reject(new TypeError("Failed to fetch"));
      },
    });
    const writes = [
      () => client.editStock("O-", { units: 3, earliestExpiry: "2099-01-01" }),
      () =>
        client.createHold({
          group: "O-",
          units: 2,
          neededBy: "2099-01-01T10:00:00Z",
          requestRef: "BB-4M8XQ2",
          callerOrigin: "http://127.0.0.1:8090",
        }),
      () => client.approveHold("NGH-AAAAAB"),
      () => client.rejectHold("NGH-AAAAAB", "Units reserved for theatre."),
    ];
    for (const write of writes) {
      calls = 0;
      expect(await write()).toEqual(
        write === writes[1]
          ? {
              ok: false,
              uncertain: true,
              reason: "Confirmation uncertain. Check hold status before trying again.",
            }
          : { ok: false, reason: UNREACHABLE },
      );
      expect(calls).toBe(1);
    }
  });
});
