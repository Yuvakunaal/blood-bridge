import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkSchema,
  validateData,
} from "../../../agentic-web/skills/agentify-website/runtime/actions.js";
import northgate from "../../../sites/northgate.json";
import type { ActionDefinition } from "../src/agent/stock-action.js";

const MANIFEST = JSON.parse(
  readFileSync(new URL("../agent/agent-manifest.tmpl.json", import.meta.url), "utf8"),
);
const DESK_ORIGIN = "http://127.0.0.1:8090";

describe("bank page actions", () => {
  it("register exactly the manifest's agentTools, with schemas the runtime accepts", async () => {
    const { ACTIONS, AGENT_TOOLS } = await import("../src/agent/site-actions.js");
    expect(AGENT_TOOLS).toEqual(MANIFEST.actions.agentTools);
    for (const action of ACTIONS) expect(() => checkSchema(action.inputSchema)).not.toThrow();
  });

  it("get_stock reads the page's own board, unit IDs included", async () => {
    const { ACTIONS } = await import("../src/agent/site-actions.js");
    validateData(ACTIONS[0]!.inputSchema, { group: "O neg" });
    const result = ACTIONS[0]!.execute({ group: "O neg" }) as {
      ok: boolean;
      rows: { group: string; unitIds?: string[] }[];
      bank: { page: string };
    };
    expect(result.ok).toBe(true);
    expect(result.rows.map((r) => r.group)).toEqual(["O-"]);
    expect(result.rows[0]!.unitIds!.length).toBeGreaterThan(0);
    expect(result.bank.page).toBe("http://localhost:8081/");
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

  it("shares get_stock only, as a read, with the hospital desk's exact origin and never '*'", () => {
    expect(shared.map((a) => [a.name, a.effect, a.availability])).toEqual([
      ["get_stock", "read", "bridge"],
    ]);
    expect(shared[0]!.callerOrigins).toEqual([DESK_ORIGIN]);
    expect(shared[0]!.callerOrigins).not.toContain("*");
    expect(MANIFEST.actions.agentTools).toContain("get_stock");
  });

  it("answers from fresh seed stock, without unit IDs", () => {
    const result = shared[0]!.execute({ group: "B-" }) as {
      ok: boolean;
      rows: Record<string, unknown>[];
    };
    expect(result.ok).toBe(true);
    expect(result.rows).toEqual([expect.objectContaining({ group: "B-", units: 2 })]);
    expect(result.rows[0]).not.toHaveProperty("unitIds");
  });
});
