import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// The runtime's own schema checks, read from the untouched agentic-web copy.
import {
  checkSchema,
  validateData,
} from "../../../agentic-web/skills/agentify-website/runtime/actions.js";
import { observeBankReceipts } from "../src/desk/bank-receipts.js";
import { BANKS, originOf } from "../src/sites.js";
import { patientPrivate } from "../src/desk/private.js";
import { desk } from "../src/desk/store.js";
import { ACTIONS, AGENT_TOOLS, registerActions } from "../src/agent/site-actions.js";

const MANIFEST = JSON.parse(
  readFileSync(new URL("../agent/agent-manifest.tmpl.json", import.meta.url), "utf8"),
);
const byName = (name: string) => ACTIONS.find((a) => a.name === name)!;

/** Run an action as the runtime would: check its arguments against its schema first. */
function call(name: string, args: Record<string, unknown> = {}) {
  const action = byName(name);
  validateData(action.inputSchema, args);
  return action.execute(args) as Record<string, unknown>;
}

describe("desk site actions", () => {
  it("register exactly the actions the manifest lists in agentTools", () => {
    const names: string[] = [];
    registerActions({ register: (d) => names.push(d.name) });
    expect(names).toEqual(MANIFEST.actions.agentTools);
    expect(AGENT_TOOLS).toEqual(MANIFEST.actions.agentTools);
  });

  it.each(ACTIONS.map((a) => [a.name, a] as const))(
    "%s has a schema the runtime accepts",
    (_name, action) => {
      expect(() => checkSchema(action.inputSchema)).not.toThrow();
    },
  );

  it("only sign_off_request cannot be undone, and every write says to run only when the visitor asks", () => {
    expect(ACTIONS.filter((a) => a.effect === "irreversible").map((a) => a.name)).toEqual([
      "sign_off_request",
    ]);
    for (const action of ACTIONS.filter((a) => a.effect === "write")) {
      expect(action.description).toContain("only when the visitor asks");
    }
  });

  it("the runtime refuses extra arguments, such as a patient's name", () => {
    expect(() =>
      validateData(byName("draft_request").inputSchema, {
        group: "O-",
        units: 2,
        neededBy: "2026-12-18T14:30:00+05:30",
        urgency: "urgent",
        patientName: "Asha Verma",
      }),
    ).toThrow(/patientName/);
  });

  it("runs the whole flow through the page's own desk, and never returns patient details", () => {
    desk.newRequest();
    patientPrivate.set({ name: "Asha Verma", mrn: "SCH-0042871" });
    const neededBy = new Date(Date.now() + 3 * 3_600_000).toISOString();

    const state = call("get_desk_state");
    expect(state).toMatchObject({
      status: "empty",
      banks: [
        { bankId: "northgate", tool: "northgate_blood_centre", travelMinutes: 35 },
        { bankId: "riverside", tool: "riverside_blood_bank", travelMinutes: 20 },
        { bankId: "hillview", tool: "hillview_blood_centre", travelMinutes: 50 },
      ],
    });
    expect(state.banks).toMatchObject(
      BANKS.map((bank) => ({ bankId: bank.id, page: originOf(bank) + "/" })),
    );
    expect(state.now).toMatchObject({ iso: expect.stringMatching(/[+-]\d{2}:\d{2}$|Z$/) });
    expect(state).not.toHaveProperty("timeline");

    expect(
      call("draft_request", { group: "C+", units: 2, neededBy, urgency: "urgent" }),
    ).toMatchObject({ ok: false, saved: false, ask: { id: "missing_group" } });
    const draft = call("draft_request", { group: "O neg", units: 2, neededBy, urgency: "urgent" });
    expect(draft).toMatchObject({ ok: true, request: { recipient: "O-" } });
    expect(call("compatible_groups", { group: "O+" })).toMatchObject({
      ok: true,
      donors: ["O+", "O-"],
    });

    expect(
      call("record_offer", {
        bankId: "northgate",
        bankName: "Northgate Blood Centre",
        group: "O-",
        unitsAvailable: 6,
        earliestExpiry: "2099-01-01",
        travelMinutes: 35,
        updatedAt: new Date().toISOString(),
      }),
    ).toMatchObject({ ok: false });
    expect(
      call("sign_off_request", { expectedVersion: (draft as { version: number }).version }),
    ).toMatchObject({ ok: true, status: "signed_off" });
    const offer = {
      bankId: "northgate",
      bankName: "Northgate Blood Centre",
      group: "O-",
      unitsAvailable: 6,
      earliestExpiry: "2099-01-01",
      travelMinutes: 35,
      updatedAt: new Date().toISOString(),
    };
    // No stock reply from Northgate in this tab yet: nothing can be recorded.
    expect(call("record_offer", offer)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("there is no stock reply from Northgate Blood Centre"),
    });
    // Northgate's own get_stock receipt, from its bridge.
    observeBankReceipts([
      {
        action: "http://localhost:8081/northgate_blood_centre#get_stock",
        status: "succeeded",
        result: {
          ok: true,
          rows: [
            { group: "O-", units: 6, earliestExpiry: "2099-01-01", updatedAt: offer.updatedAt },
          ],
        },
      },
    ]);
    expect(call("record_offer", { ...offer, unitsAvailable: 50 })).toMatchObject({
      ok: false,
      reason: "Not recorded: Northgate Blood Centre's last stock reply says 6 units of O−, not 50.",
    });
    expect(call("record_offer", { ...offer, earliestExpiry: "2099-02-01" })).toMatchObject({
      ok: false,
      field: "earliestExpiry",
    });
    expect(call("record_offer", { ...offer, group: "O+" })).toMatchObject({ ok: false });
    expect(
      call("record_offer", {
        bankId: "northgate",
        bankName: "Northgate Blood Centre",
        group: "O-",
        unitsAvailable: 6,
        earliestExpiry: "2099-01-01",
        travelMinutes: 35,
        updatedAt: new Date().toISOString(),
      }),
    ).toMatchObject({ ok: true });
    expect(call("rank_offers")).toMatchObject({
      ok: true,
      ranked: [{ rank: 1, exactMatch: true }],
    });

    const everything = JSON.stringify(call("get_desk_state"));
    expect(everything).not.toContain("Asha Verma");
    expect(everything).not.toContain("SCH-0042871");
    patientPrivate.clear();
    desk.newRequest();
  });
});
