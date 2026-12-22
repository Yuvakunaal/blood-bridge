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

describe("partner receipt boundary", () => {
  it.each([
    "https://other.example/riverside_blood_bank#request_hold",
    "http://localhost:8082.evil.example/riverside_blood_bank#request_hold",
    "http://localhost:8082/northgate_blood_centre#request_hold",
    "http://localhost:8082/riverside_blood_bank#other#request_hold",
  ])("rejects forged %s before the reply layer can claim success", (action) => {
    const { desk, result, plan } = setup();
    desk.beginWrite(plan.tool, plan.request);
    const before = desk.getSnapshot();
    expect(observeBankReceipts([{ action, status: "succeeded", result }], desk)).toBe(false);
    expect(desk.getSnapshot()).toEqual(before);
  });

  it("discards forged stock and malformed quantities instead of caching an offer", () => {
    const { desk, receipt } = setup();
    const row = { group: "O-", units: 3, earliestExpiry: "2026-12-25" };
    const stock = receipt(1, "get_stock", { ok: true, rows: [row] });
    for (const bad of [
      { ...stock, action: "https://other.example/#get_stock" },
      { ...stock, result: { ok: true, rows: [row, row] } },
      { ...stock, result: { ok: true, rows: [{ ...row, units: "3 PRIVATE_MARKER" }] } },
      { ...stock, result: { ok: true, rows: [{ ...row, earliestExpiry: null }] } },
    ]) {
      expect(observeBankReceipts([bad], desk)).toBe(false);
      expect(desk.lastStock("riverside")).toBeUndefined();
    }
  });

  it("refuses a mixed batch before recording even the first line", () => {
    const { desk, result, plan, receipt } = setup();
    desk.beginWrite(plan.tool, plan.request);
    const before = desk.getSnapshot();
    const good = receipt(1, "request_hold", result);
    expect(
      observeBankReceipts([good, { ...good, action: "https://other.example/#request_hold" }], desk),
    ).toBe(false);
    expect(desk.getSnapshot()).toEqual(before);
  });

  it.each([
    {},
    { ok: "yes" },
    { ok: false },
    { ok: true, status: "approved" },
    { ok: false, reason: "Timed out while saving" },
  ])("keeps ambiguous writes unresolved for malformed reply %#", (result) => {
    const { desk, create, plan, receipt, rank } = setup();
    desk.beginWrite(plan.tool, plan.request);
    expect(observeBankReceipts([receipt(1, "request_hold", result)], desk)).toBe(false);
    const restored = create();
    expect(restored.getSnapshot()).toMatchObject({ holds: [], uncertain: { bankId: "riverside" } });
    expect(restored.prepareHold({ purpose: "reserve", bankId: "riverside" }, rank).ok).toBe(false);
  });

  it("does not unlock a timed-out write on unverified absence", () => {
    const { desk, plan, receipt, result, rank } = setup();
    desk.beginWrite(plan.tool, plan.request);
    observeBankReceipts(
      [{ ...receipt(1, "request_hold", result), status: "unknown", error: "Timed out" }],
      desk,
    );
    desk.endTurn();
    expect(desk.prepareHold({ purpose: "status" })).toMatchObject({
      ok: true,
      holdRef: result.requestRef,
    });
    const missing = { ok: false, missing: "yes", requestRef: result.requestRef, reason: "No hold" };
    expect(observeBankReceipts([receipt(1, "get_hold_status", missing)], desk)).toBe(false);
    expect(desk.getSnapshot().uncertain).toBeTruthy();
    expect(desk.prepareHold({ purpose: "reserve" }, rank).ok).toBe(false);
  });

  it("rejects invalid tool arguments and discards the previous write intent", () => {
    const { desk, plan, rank } = setup();
    const before = desk.getSnapshot();
    for (const extra of [
      { units: 0 },
      { units: 1.5 },
      { units: "3" },
      { group: "unknown" },
      { patientName: "PRIVATE_MARKER" },
    ]) {
      const refused = desk.prepareHold({ purpose: "reserve", bankId: "riverside", ...extra }, rank);
      expect(refused.ok).toBe(false);
      expect(JSON.stringify(refused)).not.toContain("PRIVATE_MARKER");
      expect(desk.beginWrite(plan.tool, plan.request)).toBe(false);
      expect(desk.getSnapshot()).toEqual(before);
    }
  });
});

describe("holds when every bank together is short", () => {
  function short(stock: Record<string, number>) {
    const { desk } = setup();
    const { request } = desk.getSnapshot();
    const rank = (need: number, used: string[] = []) =>
      rankBanks(
        { ...request!, units: need },
        BANKS.filter((b) => stock[b.id] && !used.includes(b.id)).map((b) => ({
          bankId: b.id,
          bankName: b.name,
          travelMinutes: b.travelMinutes,
          unitsAvailable: stock[b.id]!,
          group: "O-",
          earliestExpiry: "2026-12-25",
          updatedAt: "2026-12-20T10:00:00Z",
        })),
        new Date("2026-12-20T10:00:00Z"),
      );
    return { desk, rank };
  }
  it("holds the 2 available of 4 and leaves 2 still needed, pending kept apart", () => {
    const { desk, rank } = short({ riverside: 2 });
    const plan = desk.prepareHold({ purpose: "reserve", units: 2 }, rank(4));
    expect(plan).toMatchObject({
      ok: true,
      bankId: "riverside",
      units: 2,
      stillNeeded: 2,
      onlyHold: true,
      request: expect.stringContaining("Hold 2 units of O"),
    });
    const { reference, request } = desk.getSnapshot();
    const hold = {
      ok: true,
      requestRef: reference,
      reference: "RVH-123456",
      status: "pending",
      group: "O-",
      units: 2,
      neededBy: request!.neededBy,
    };
    expect(desk.recordHold("riverside", hold).ok).toBe(true);
    expect(remainingUnits(desk.getSnapshot())).toBe(2);
    expect(reservationLabel(desk.getSnapshot())).not.toBe("Reserved");
    desk.updateHold("riverside", { ...hold, status: "approved" });
    expect(remainingUnits(desk.getSnapshot())).toBe(2);
    expect(reservationLabel(desk.getSnapshot())).toBe("Partially reserved");
  });
  it("never adjusts the number: another amount is refused", () => {
    const { desk, rank } = short({ riverside: 2 });
    for (const units of [1, 3, 4])
      expect(desk.prepareHold({ purpose: "reserve", units }, rank(4)).ok).toBe(false);
  });
  it("picks the bank with that many, and asks for one bank when the total spans two", () => {
    const { desk, rank } = short({ riverside: 2, northgate: 1 });
    expect(desk.prepareHold({ purpose: "reserve", units: 1 }, rank(4))).toMatchObject({
      ok: true,
      bankId: "northgate",
      stillNeeded: 3,
    });
    const total = desk.prepareHold({ purpose: "reserve", units: 3 }, rank(4));
    expect(total).toMatchObject({
      ok: false,
      reason:
        "Available to hold now: Riverside 2 O−, Northgate 1 O−. Name one bank, and confirm each bank separately.",
    });
  });
  it("says nothing is still needed when the hold covers the request", () => {
    const { desk, rank } = short({ riverside: 6 });
    const plan = desk.prepareHold({ purpose: "reserve" }, rank(4));
    expect(plan).toMatchObject({ ok: true, units: 4 });
    expect(plan).not.toHaveProperty("stillNeeded");
  });
});
