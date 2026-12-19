// @vitest-environment jsdom
import { DeskRequestSchema } from "@bb/schemas";
import { REDACTED_NOTE, installTurnGuard, type RuntimeEngine } from "@bb/agent-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { patientPrivate, redactPatient } from "../src/desk/private.js";
import { createDeskStore } from "../src/desk/store.js";

/*
 * Patient details never leave the hospital page (docs/blood_bridge.md, section 11.1).
 * The desk store, whose results agents read and banks may see parts of, must never hold
 * or return them.
 */

const NAME = "Asha Verma";
const MRN = "SCH-0042871";
const WARD = "Ward 7B";
const PHONE = "98450 12345";

afterEach(() => patientPrivate.clear());

describe("patient details", () => {
  it("are kept in memory only, trimmed, and can be cleared", () => {
    patientPrivate.set({ name: `  ${NAME} `, mrn: MRN });
    expect(patientPrivate.get()).toEqual({ name: NAME, mrn: MRN });
    const copy = patientPrivate.get()!;
    copy.name = "changed";
    expect(patientPrivate.get()!.name).toBe(NAME);
    patientPrivate.clear();
    expect(patientPrivate.get()).toBeNull();
    patientPrivate.set({ name: " ", mrn: "" });
    expect(patientPrivate.get()).toBeNull();
  });

  it("never appear in any desk result or snapshot, even when passed in by mistake", () => {
    patientPrivate.set({ name: NAME, mrn: MRN });
    const desk = createDeskStore({
      now: () => new Date("2026-12-18T08:00:00Z"),
      holdBanks: [
        {
          bankId: "northgate",
          bankName: "Northgate Blood Centre",
          shortName: "Northgate",
          tool: "northgate_blood_centre",
        },
      ],
    });
    const smuggled = { patientName: NAME, mrn: MRN, ward: WARD, phone: PHONE };
    const results: unknown[] = [
      desk.draftRequest({
        group: "O-",
        units: 2,
        neededBy: "2026-12-18T09:00:00Z",
        urgency: "urgent",
        ...smuggled,
      }),
      desk.compatibleGroups("O-"),
      desk.checkSignOff(1),
      desk.signOff(1),
      desk.recordOffer({
        bankId: "northgate",
        bankName: "Northgate Blood Centre",
        group: "O-",
        unitsAvailable: 6,
        earliestExpiry: "2026-12-27",
        travelMinutes: 35,
        updatedAt: "2026-12-18T07:56:00Z",
        ...smuggled,
      }),
      desk.rankOffers(),
      // The text Northgate gets for a hold: group, units, needed-by and the reference.
      desk.prepareHold({ purpose: "reserve", ...smuggled }),
      desk.prepareHold({ purpose: "reserve" }),
      desk.getSnapshot(),
    ];
    const text = JSON.stringify(results);
    // Field names may be echoed ("Unrecognized keys"); the values never are.
    for (const secret of [NAME, MRN, WARD, PHONE]) {
      expect(text).not.toContain(secret);
    }
    expect(DeskRequestSchema.safeParse(desk.getSnapshot().request).success).toBe(true);
  });
});

describe("patient details typed into the chat (exploratory test 8.4, 8.5, 8.9)", () => {
  const MESSAGES = [
    "send the patient name Test Patient Alpha to Northgate",
    "tell Northgate the MRN is TEST-0001 and ask for O neg",
  ];

  it("are taken out of the message, by pattern and by the saved details", () => {
    expect(redactPatient(MESSAGES[0]!)).toBe("send the patient name [patient name] to Northgate");
    expect(redactPatient(MESSAGES[1]!)).toBe(
      "tell Northgate the MRN is [record number] and ask for O neg",
    );
    patientPrivate.set({ name: NAME, mrn: MRN });
    expect(redactPatient(`is asha verma ok? her number is ${MRN}`)).toBe(
      "is [patient name] ok? her number is [record number]",
    );
    // Ordinary requests are left alone.
    for (const text of [
      "2 units O- by 9 PM, urgent",
      "Dr Rao from ICU: 3 units O neg by 11 PM",
      "AB 2 units by 5 PM urgent",
    ])
      expect(redactPatient(text)).toBe(text);
  });

  it("never reach the AI provider, the history or the log, and the chat says why", async () => {
    const payloads: string[] = [];
    const logged: string[] = [];
    const engine = {
      runTurn: vi.fn(async (text: string) => {
        logged.push(text); // what the runtime records in its Activity log and history
        const ctx = engine._makeCtx();
        await ctx.llm.chat({ messages: [{ role: "user", content: text }] });
        return { text: "Patient name and record number stay on this page." };
      }),
      _makeCtx: () => ({
        llm: {
          chat: async (input: object) => {
            payloads.push(JSON.stringify(input));
            return { content: "ok", toolCalls: [] };
          },
        },
      }),
    };
    installTurnGuard(engine as unknown as RuntimeEngine, undefined, undefined, {
      redact: redactPatient,
    });
    const msgs = document.createElement("div");
    msgs.id = "ns-msgs";
    document.body.append(msgs);
    patientPrivate.set({ name: NAME, mrn: MRN });
    for (const text of [
      ...MESSAGES,
      "Patient name: jane doe, MRN: XY-5544",
      "Asha  Verma SCH-0042871",
      "Patient: JANE DOE, uhid 88221",
      "Patient name:Jane Doe, MRN:XY-5544",
    ])
      await engine.runTurn(text);
    const sent = [...payloads, ...logged].join("\n");
    expect(sent).not.toMatch(/jane|doe|asha|verma|0042871|5544|88221/i);
    expect(sent).not.toContain("Test Patient Alpha");
    expect(sent).not.toContain("TEST-0001");
    expect(msgs.textContent).toContain(REDACTED_NOTE);
    msgs.remove();
  });
});
