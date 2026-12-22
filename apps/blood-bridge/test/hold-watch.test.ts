// @vitest-environment jsdom
import { rankBanks } from "@bb/blood-rules";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MAX_POLL_MS, POLL_MS, watchHolds, type StatusReader } from "../src/desk/hold-watch.js";
import { createDeskStore, remainingUnits } from "../src/desk/store.js";
import { BANKS } from "../src/sites.js";

let visibility: DocumentVisibilityState;
let stop: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-20T10:00:00Z") });
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup() {
  const desk = createDeskStore({
    holdBanks: BANKS.map((b) => ({
      bankId: b.id,
      bankName: b.name,
      shortName: b.shortName,
      tool: b.networkName,
    })),
  });
  desk.draftRequest({ group: "O-", units: 4, neededBy: "2026-12-20T13:00:00Z", urgency: "urgent" });
  desk.signOff(desk.getSnapshot().version);
  const { request, reference } = desk.getSnapshot();
  const ranking = (need: number, ids: string[]) =>
    rankBanks(
      { ...request!, units: need },
      BANKS.filter((b) => ids.includes(b.id)).map((b) => ({
        bankId: b.id,
        bankName: b.name,
        travelMinutes: b.travelMinutes,
        unitsAvailable: 2,
        group: "O-",
        earliestExpiry: "2026-12-27",
        updatedAt: "2026-12-20T10:00:00Z",
      })),
      new Date(),
    );
  const receipt = {
    ok: true,
    requestRef: reference,
    reference: "RVH-123456",
    status: "pending",
    group: "O-",
    units: 2,
    neededBy: request!.neededBy,
  };
  const place = () => {
    expect(
      desk.prepareHold({ purpose: "reserve", bankId: "riverside" }, ranking(4, ["riverside"])).ok,
    ).toBe(true);
    expect(desk.recordHold("riverside", receipt).ok).toBe(true);
  };
  const reader = {
    read: vi.fn<StatusReader["read"]>(async () => receipt),
    close: vi.fn(),
  };
  return { desk, place, reader, receipt, ranking };
}
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const hold = (desk: ReturnType<typeof createDeskStore>) => desk.getSnapshot().holds[0]!;

it("shows a bank's approval at the next check, then stops asking", async () => {
  const { desk, place, reader, receipt } = setup();
  stop = watchHolds({ desk, reader, busy: () => false });
  await tick(POLL_MS * 3);
  expect(reader.read).not.toHaveBeenCalled();
  place();
  const { version, timeline } = desk.getSnapshot();
  await tick(POLL_MS);
  expect(reader.read).toHaveBeenCalledTimes(1);
  expect(reader.read.mock.calls[0]).toEqual([BANKS[1], "RVH-123456"]);
  // Nothing changed: only "Last checked" moves.
  expect(desk.getSnapshot()).toMatchObject({ version, timeline: timeline });
  expect(hold(desk).checkedAt).toBe(new Date(Date.now()).toISOString());

  reader.read.mockResolvedValue({ ...receipt, status: "approved" });
  await tick(POLL_MS);
  expect(hold(desk).status).toBe("approved");
  expect(remainingUnits(desk.getSnapshot())).toBe(2);
  expect(desk.getSnapshot().timeline.at(-1)!.text).toContain("Riverside approved hold RVH-123456");
  await tick(POLL_MS * 10);
  expect(reader.read).toHaveBeenCalledTimes(2);
  expect(reader.close).toHaveBeenCalled();
});

it("checks when the tab gets focus back, and never while it is hidden", async () => {
  const { desk, place, reader, receipt } = setup();
  place();
  visibility = "hidden";
  stop = watchHolds({ desk, reader, busy: () => false });
  await tick(POLL_MS * 5);
  expect(reader.read).not.toHaveBeenCalled();
  reader.read.mockResolvedValue({ ...receipt, status: "rejected", reason: "Theatre." });
  visibility = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  await tick();
  expect(reader.read).toHaveBeenCalledTimes(1);
  expect(hold(desk)).toMatchObject({ status: "rejected", reason: "Theatre." });
});

it("leaves a running turn alone, even one that starts during a check", async () => {
  const { desk, place, reader, receipt } = setup();
  place();
  let busy = true;
  stop = watchHolds({ desk, reader, busy: () => busy });
  await tick(POLL_MS * 2);
  expect(reader.read).not.toHaveBeenCalled();
  busy = false;
  reader.read.mockImplementation(async () => {
    busy = true;
    return { ...receipt, status: "approved" };
  });
  await tick(POLL_MS);
  expect(reader.read).toHaveBeenCalledTimes(1);
  expect(hold(desk).status).toBe("pending");
});

it("waits longer after failures, up to a limit, and recovers", async () => {
  const { desk, place, reader } = setup();
  place();
  reader.read.mockRejectedValue(new Error("Action bridge unavailable."));
  stop = watchHolds({ desk, reader, busy: () => false });
  await tick();
  expect(reader.read).toHaveBeenCalledTimes(1);
  await tick(POLL_MS);
  expect(reader.read).toHaveBeenCalledTimes(1);
  await tick(POLL_MS);
  expect(reader.read).toHaveBeenCalledTimes(2);
  await tick(MAX_POLL_MS * 3);
  expect(reader.read).toHaveBeenCalledTimes(5);
  expect(hold(desk).status).toBe("pending");
});

it("ignores another request's status and keeps a hold being prepared elsewhere", async () => {
  const { desk, place, reader, receipt, ranking } = setup();
  place();
  for (const bad of [
    { requestRef: "BB-999999" },
    { reference: "RVH-999999" },
    { units: 3 },
    { status: "done" },
  ])
    expect(desk.refreshHold("riverside", { ...receipt, status: "approved", ...bad }).ok).toBe(
      false,
    );
  expect(hold(desk).status).toBe("pending");

  expect(
    desk.prepareHold({ purpose: "reserve", bankId: "northgate" }, ranking(2, ["northgate"])).ok,
  ).toBe(true);
  expect(desk.refreshHold("riverside", { ...receipt, status: "approved" }).ok).toBe(true);
  expect(desk.recordHold("northgate", { ...receipt, reference: "NGH-123456" }).ok).toBe(true);
  expect(desk.getSnapshot().holds.map((h) => h.status)).toEqual(["approved", "pending"]);
  void reader;
});
