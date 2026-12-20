import { describe, it, expect } from "vitest";
import { rankBanks } from "@bb/blood-rules";
import { BANKS, networkUrlOf } from "../src/sites.js";
import { createDeskStore, remainingUnits, reservationLabel } from "../src/desk/store.js";
import { observeBankReceipts } from "../src/desk/bank-receipts.js";

function setup() {
  let saved = "";
  const now = new Date("2026-12-20T10:00:00Z");
  const create = () =>
    createDeskStore({
      now: () => now,
      storage: {
        getItem: () => saved,
        setItem: (_, value) => {
          saved = value;
        },
      },
      holdBanks: BANKS.map((b) => ({
        bankId: b.id,
        bankName: b.name,
        shortName: b.shortName,
        tool: b.networkName,
      })),
    });
  const desk = create();
  desk.draftRequest({ group: "O-", units: 4, neededBy: "2026-12-20T12:00:00Z", urgency: "urgent" });
  desk.signOff(1);
  const state = desk.getSnapshot();
  const rank = rankBanks(
    state.request!,
    BANKS.map((b, i) => ({
      bankId: b.id,
      bankName: b.name,
      travelMinutes: b.travelMinutes,
      unitsAvailable: i === 1 ? 3 : 1,
      group: "O-",
      earliestExpiry: "2026-12-25",
      updatedAt: now.toISOString(),
    })),
    now,
  );
  const plan = desk.prepareHold({ purpose: "reserve", bankId: "riverside" }, rank);
  if (!plan.ok) throw Error(plan.reason);
  const result = {
    ok: true,
    requestRef: state.reference,
    reference: "RVH-123456",
    status: "pending",
    group: "O-",
    units: 3,
    neededBy: state.request!.neededBy,
  };
  const receipt = (i: number, name: string, data: object) => ({
    action: networkUrlOf(BANKS[i]!) + "#" + name,
    status: "succeeded",
    result: data,
  });
  return { create, desk, plan, result, rank, receipt };
}

describe("per-bank holds", () => {
  it("guards a write in flight and reconciles by signed request after reload", () => {
    const { create, desk, plan, result, rank, receipt } = setup();
    expect(desk.beginWrite(plan.tool, plan.request)).toBe(true);
    expect(desk.beginWrite(plan.tool, plan.request)).toBe(false);
    expect(desk.prepareHold({ purpose: "reserve" }, rank).ok).toBe(false);
    const restored = create();
    expect(restored.prepareHold({ purpose: "reserve" }, rank).ok).toBe(false);
    expect(restored.prepareHold({ purpose: "status" })).toMatchObject({
      holdRef: result.requestRef,
    });
    for (const bad of [
      { units: 2 },
      { reference: "NGH-123456" },
      { group: "O+" },
      { requestRef: "BB-999999" },
      { neededBy: "2026-12-20T12:01:00Z" },
    ]) {
      expect(
        observeBankReceipts([receipt(1, "get_hold_status", { ...result, ...bad })], restored),
      ).toBe(false);
      expect(restored.getSnapshot().uncertain).toBeTruthy();
    }
    expect(
      observeBankReceipts(
        [receipt(1, "get_hold_status", { ...result, status: "approved" })],
        restored,
      ),
    ).toBe(true);
    expect(restored.getSnapshot().uncertain).toBeNull();
    expect(remainingUnits(restored.getSnapshot())).toBe(1);
    expect(create().prepareHold({ purpose: "reserve", bankId: "riverside" }, rank).ok).toBe(false);
  });
  it("rejects wrong origins, quantities, references and minute changes, keeps the other leg", () => {
    const { desk, plan, result, rank, receipt } = setup();
    desk.beginWrite(plan.tool, plan.request);
    for (const bad of [
      receipt(0, "request_hold", result),
      receipt(1, "request_hold", { ...result, reference: "NGH-123456" }),
      receipt(1, "request_hold", { ...result, units: 4 }),
      receipt(1, "request_hold", { ...result, neededBy: "2026-12-20T12:01:00Z" }),
    ]) {
      expect(observeBankReceipts([bad], desk)).toBe(false);
      expect(desk.getSnapshot().holds).toHaveLength(0);
    }
    expect(observeBankReceipts([receipt(1, "request_hold", result)], desk)).toBe(true);
    expect(desk.prepareHold({ purpose: "reserve", bankId: "northgate" }, rank).ok).toBe(true);
    const second = { ...result, reference: "NGH-654321", units: 1 };
    expect(desk.recordHold("northgate", second).ok).toBe(true);
    expect(remainingUnits(desk.getSnapshot())).toBe(0);
    expect(desk.updateHold("northgate", { ...second, status: "rejected" }).ok).toBe(true);
    expect(desk.updateHold("riverside", { ...result, status: "approved" }).ok).toBe(true);
    expect(remainingUnits(desk.getSnapshot())).toBe(1);
    expect(desk.getSnapshot().holds.map((h) => h.status)).toEqual(["approved", "rejected"]);
  });
  it("lets a bank take a new hold after rejecting one, but never beside a pending or approved one", () => {
    const { desk, plan, result, rank, receipt } = setup();
    desk.beginWrite(plan.tool, plan.request);
    expect(observeBankReceipts([receipt(1, "request_hold", result)], desk)).toBe(true);
    // Pending at Riverside: no second hold there.
    expect(desk.prepareHold({ purpose: "reserve", bankId: "riverside" }, rank).ok).toBe(false);
    expect(
      desk.updateHold("riverside", { ...result, status: "rejected", reason: "Theatre." }).ok,
    ).toBe(true);
    expect(remainingUnits(desk.getSnapshot())).toBe(4);
    // Rejected: Riverside can be asked again, and the new hold replaces the old one.
    const again = desk.prepareHold({ purpose: "reserve", bankId: "riverside" }, rank);
    expect(again).toMatchObject({ ok: true, bankId: "riverside", units: 3 });
    if (!again.ok) return;
    expect(desk.beginWrite(again.tool, again.request)).toBe(true);
    const fresh = { ...result, reference: "RVH-654321" };
    expect(observeBankReceipts([receipt(1, "request_hold", fresh)], desk)).toBe(true);
    expect(desk.getSnapshot().holds).toMatchObject([
      { reference: "RVH-654321", status: "pending" },
    ]);
    // Approved: still no second hold.
    expect(desk.updateHold("riverside", { ...fresh, status: "approved" }).ok).toBe(true);
    expect(desk.prepareHold({ purpose: "reserve", bankId: "riverside" }, rank).ok).toBe(false);
  });
  it("labels the request Reserved only when approved legs cover every unit and none is pending", () => {
    const { desk, plan, result, rank, receipt } = setup();
    expect(reservationLabel(desk.getSnapshot())).toBeNull();
    desk.beginWrite(plan.tool, plan.request);
    observeBankReceipts([receipt(1, "request_hold", result)], desk);
    // Riverside 3 of 4, pending: nothing approved yet.
    expect(reservationLabel(desk.getSnapshot())).toBeNull();
    desk.updateHold("riverside", { ...result, status: "approved" });
    // Approved, but 1 unit is still unheld.
    expect(reservationLabel(desk.getSnapshot())).toBe("Partially reserved");
    const northgate = desk.prepareHold({ purpose: "reserve", bankId: "northgate" }, rank);
    expect(northgate.ok).toBe(true);
    const second = { ...result, reference: "NGH-654321", units: 1 };
    expect(desk.recordHold("northgate", second).ok).toBe(true);
    // Every unit held, but Northgate's leg is still pending.
    expect(remainingUnits(desk.getSnapshot())).toBe(0);
    expect(reservationLabel(desk.getSnapshot())).toBe("Partially reserved");
    desk.updateHold("northgate", { ...second, status: "approved" });
    expect(reservationLabel(desk.getSnapshot())).toBe("Reserved");
  });
});
