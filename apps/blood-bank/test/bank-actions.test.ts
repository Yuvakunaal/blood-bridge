import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  checkSchema,
  validateData,
} from "../../../agentic-web/skills/agentify-website/runtime/actions.js";
import northgate from "../../../sites/northgate.json";
import type { ActionDefinition } from "../src/agent/stock-action.js";
import { apiFetch } from "./api-fetch.js";

const MANIFEST = JSON.parse(
  readFileSync(new URL("../agent/agent-manifest.tmpl.json", import.meta.url), "utf8"),
);
const DESK_ORIGIN = "http://127.0.0.1:8090";
/** Actions only the bridge shares: the page has no action of these names. */
const BRIDGE_ONLY = ["request_hold", "get_hold_status"];

// Every action reads the bank's real API, on a fresh database.
beforeAll(() => {
  vi.stubGlobal("fetch", apiFetch().fetch);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

describe("bank page actions", () => {
  it("register exactly the manifest's agentTools, with schemas the runtime accepts", async () => {
    const { ACTIONS, AGENT_TOOLS } = await import("../src/agent/site-actions.js");
    expect([...AGENT_TOOLS, ...BRIDGE_ONLY]).toEqual(MANIFEST.actions.agentTools);
    for (const action of ACTIONS) expect(() => checkSchema(action.inputSchema)).not.toThrow();
  });

  it("get_stock reads the live stock, unit IDs included", async () => {
    const { ACTIONS } = await import("../src/agent/site-actions.js");
    validateData(ACTIONS[0]!.inputSchema, { group: "O neg" });
    const result = (await ACTIONS[0]!.execute({ group: "O neg" })) as {
      ok: boolean;
      rows: { group: string; unitIds?: string[] }[];
      bank: { page: string };
    };
    expect(result.ok).toBe(true);
    expect(result.rows.map((r) => r.group)).toEqual(["O-"]);
    expect(result.rows[0]!.unitIds!.length).toBeGreaterThan(0);
    expect(result.bank.page).toBe("http://localhost:8081/");
    expect(result).toHaveProperty("lastStaffUpdate");
    expect(result.rows[0]).not.toHaveProperty("held");
  });
});

describe("what the bank shares through its bridge", () => {
  let shared: ActionDefinition[];

  beforeAll(async () => {
    // scripts/render-agent-files.mjs fills these in when it bundles the file.
    Object.assign(globalThis, {
      __BANK_SITE__: northgate,
      __BANK_PAGE__: "http://localhost:8081/",
      __CALLER_ORIGINS__: [DESK_ORIGIN],
    });
    shared = [];
    const { registerActions } = await import("../src/agent/bridge-actions.js");
    registerActions({ register: (d) => shared.push(d) });
  });

  afterAll(() => {
    for (const key of ["__BANK_SITE__", "__BANK_PAGE__", "__CALLER_ORIGINS__"])
      delete (globalThis as Record<string, unknown>)[key];
  });

  it("shares get_stock, request_hold and get_hold_status only, with the desk's exact origin and never '*'", () => {
    expect(shared.map((a) => [a.name, a.effect, a.availability])).toEqual([
      ["get_stock", "read", "bridge"],
      ["request_hold", "write", "bridge"],
      ["get_hold_status", "read", "bridge"],
    ]);
    for (const action of shared) {
      expect(action.callerOrigins).toEqual([DESK_ORIGIN]);
      expect(MANIFEST.actions.agentTools).toContain(action.name);
      expect(() => checkSchema(action.inputSchema)).not.toThrow();
    }
    // The write shows its own confirmation in Northgate's window.
    expect(shared[1]!.confirmsInWindow).toBe(true);
  });

  it("request_hold takes only group, units, needed-by and the desk's reference", () => {
    const schema = shared[1]!.inputSchema as {
      properties: Record<string, unknown>;
      required: string[];
      additionalProperties: boolean;
    };
    expect(Object.keys(schema.properties)).toEqual([
      "additional",
      "group",
      "units",
      "neededBy",
      "requestRef",
    ]);
    expect(schema.required).toEqual(["group", "units", "neededBy", "requestRef"]);
    expect(schema.additionalProperties).toBe(false);
    expect(() =>
      validateData(schema, {
        group: "O-",
        units: 2,
        neededBy: "2026-12-19T23:00:00+05:30",
        requestRef: "BB-4M8XQ2",
        patientName: "A. Kumar",
      }),
    ).toThrow();
  });

  it("answers from the live stock, without unit IDs, with when staff last updated it", async () => {
    const result = (await shared[0]!.execute({ group: "B-" })) as {
      ok: boolean;
      rows: Record<string, unknown>[];
    };
    expect(result.ok).toBe(true);
    expect(result.rows).toEqual([expect.objectContaining({ group: "B-", units: 2 })]);
    expect(result.rows[0]).not.toHaveProperty("unitIds");
    expect(result.rows[0]).not.toHaveProperty("held");
    // No staff edit is recorded on the seed board, so none is claimed (8).
    expect(result.rows[0]).toMatchObject({ editedAt: null });
    expect(result).toMatchObject({ lastStaffUpdate: null });
  });
});

describe("get_hold_status through the bridge", () => {
  it("reads one hold's status by reference, with a summary written by code", async () => {
    const api = apiFetch();
    vi.stubGlobal("fetch", api.fetch);
    const { holdStatusAction } = await import("../src/agent/hold-actions.js");
    const { createBankApi } = await import("../src/bank/api.js");
    const client = createBankApi({
      shortName: "Northgate",
      base: "http://localhost:8081/api/",
      fetch: api.fetch,
    });
    const action = holdStatusAction({
      api: client,
      callers: [DESK_ORIGIN],
      shortName: "Northgate",
      holdPrefix: northgate.holdPrefix,
    });
    validateData(action.inputSchema, { reference: "NGH-AAAAAB" });
    expect(() =>
      validateData(action.inputSchema, { reference: "NGH-AAAAAB", group: "O-" }),
    ).toThrow();
    await client.createHold({
      group: "O-",
      units: 2,
      neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      requestRef: "BB-4M8XQ2",
      callerOrigin: DESK_ORIGIN,
    });
    expect(await action.execute({ reference: "NGH-AAAAAB" })).toMatchObject({
      ok: true,
      status: "pending",
      requestRef: "BB-4M8XQ2",
      summary: "Hold NGH-AAAAAB for 2 units of O− is waiting for Northgate staff to approve it.",
    });
    await client.approveHold("NGH-AAAAAB");
    expect(await action.execute({ reference: "NGH-AAAAAB" })).toMatchObject({
      status: "approved",
      summary:
        "Northgate staff approved hold NGH-AAAAAB: 2 units of O− are reserved for request BB-4M8XQ2.",
    });
    expect(await action.execute({ reference: "NGH-ZZZZZZ" })).toEqual({
      ok: false,
      reason: "Northgate Blood Centre has no hold NGH-ZZZZZZ.",
    });
    // One unit takes a singular verb.
    const one = await client.createHold({
      group: "A+",
      units: 1,
      neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      requestRef: "BB-ONE111",
      callerOrigin: DESK_ORIGIN,
    });
    if (!one.ok) throw new Error(one.reason);
    const ref = one.hold.reference;
    await client.approveHold(ref);
    expect(await action.execute({ reference: ref })).toMatchObject({
      summary: `Northgate staff approved hold ${ref}: 1 unit of A+ is reserved for request BB-ONE111.`,
    });
  });

  it("says why a hold was rejected", async () => {
    const api = apiFetch();
    const { holdStatusAction } = await import("../src/agent/hold-actions.js");
    const { createBankApi } = await import("../src/bank/api.js");
    const client = createBankApi({
      shortName: "Northgate",
      base: "http://localhost:8081/api/",
      fetch: api.fetch,
    });
    const action = holdStatusAction({
      api: client,
      callers: [DESK_ORIGIN],
      shortName: "Northgate",
      holdPrefix: northgate.holdPrefix,
    });
    await client.createHold({
      group: "A-",
      units: 1,
      neededBy: new Date(Date.now() + 3_600_000).toISOString(),
      requestRef: "BB-4M8XQ2",
      callerOrigin: DESK_ORIGIN,
    });
    await client.rejectHold("NGH-AAAAAB", "Units reserved for theatre.");
    expect(await action.execute({ reference: "NGH-AAAAAB" })).toMatchObject({
      status: "rejected",
      reason: "Units reserved for theatre.",
      summary:
        "Northgate staff rejected hold NGH-AAAAAB for 1 unit of A−: Units reserved for theatre.",
    });
  });
});

it("staff tools read live values and manual edits without exposing unit identifiers", async () => {
  const { staffReads } = await import("../src/agent/staff-reads.js");
  const api = apiFetch();
  vi.stubGlobal("fetch", api.fetch);
  const read = (name: string) => staffReads.find((a) => a.name === name)!.execute({});
  expect(staffReads.every((a) => a.effect === "read" && a.availability === "local-only")).toBe(
    true,
  );
  await api.fetch("http://localhost:8081/api/stock/A%2B", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ units: 9, earliestExpiry: "2099-01-01" }),
  });
  expect(await read("stock_edits")).toMatchObject({
    edits: [{ bloodGroup: "A+", previousUnits: 14, units: 9 }],
  });
  const stock = await read("stock_summary");
  expect(stock).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({ group: "A+", units: 9, editedAt: expect.any(String) }),
    ]),
  });
  expect(JSON.stringify(stock)).not.toContain("unitIds");
  expect(await read("list_holds")).toMatchObject({ holds: [] });
  expect(api.calls.slice(1).every((c) => c.method === "GET")).toBe(true);
});
