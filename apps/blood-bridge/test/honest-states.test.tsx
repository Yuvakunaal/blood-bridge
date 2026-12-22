// @vitest-environment jsdom
import { chatActivity } from "@bb/agent-kit";
import { rankBanks } from "@bb/blood-rules";
import { TooltipProvider } from "@bb/ui";
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { comparison, type Comparison } from "../src/desk/comparison.js";
import { checkOpenConfirmation, holdSent } from "../src/desk/confirmation.js";
import { desk } from "../src/desk/store.js";
import { HoldPanel } from "../src/screens/HoldPanel.js";
import { RequestTimeline } from "../src/screens/RequestTimeline.js";
import { BANKS } from "../src/sites.js";

afterEach(() => {
  act(() => {
    chatActivity.setState({ active: false });
    comparison.board.setState({ value: null });
    desk.newRequest();
  });
});

function signedOff() {
  desk.newRequest();
  desk.draftRequest({
    group: "O-",
    units: 2,
    urgency: "urgent",
    neededBy: new Date(Date.now() + 3 * 3_600_000).toISOString(),
  });
  desk.signOff(desk.getSnapshot().version);
  return desk.getSnapshot();
}

/** The bank's window has just opened for a hold at Riverside. */
function openWindow() {
  const { request } = signedOff();
  const bank = BANKS[1]!;
  const ranking = rankBanks(
    request!,
    [
      {
        bankId: bank.id,
        bankName: bank.name,
        travelMinutes: bank.travelMinutes,
        group: "O-",
        unitsAvailable: 2,
        earliestExpiry: new Date(Date.now() + 9 * 86_400_000).toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    new Date(),
  );
  const plan = desk.prepareHold({ purpose: "reserve", bankId: "riverside" }, ranking);
  if (!plan.ok) throw Error(plan.reason);
  chatActivity.setState({ active: true });
  expect(desk.beginWrite(plan.tool, plan.request)).toBe(true);
  holdSent();
}

it("says it waits for the coordinator while the window is open, then unresolved", () => {
  openWindow();
  render(<HoldPanel />);
  expect(screen.getByRole("heading", { name: "Waiting for your confirmation" })).toBeVisible();
  expect(screen.queryByText("Confirmation unresolved")).toBeNull();
  // The chat is busy with the window, and the check still works.
  expect(screen.getByRole("button", { name: "Check hold status" })).toBeEnabled();

  act(() => chatActivity.setState({ active: false }));
  expect(screen.getByRole("heading", { name: "Confirmation unresolved" })).toBeVisible();
  expect(screen.queryByText("Waiting for your confirmation")).toBeNull();
  expect(screen.getByRole("button", { name: "Check hold status" })).toBeEnabled();
  // A later turn does not turn a lost confirmation back into an open one.
  act(() => chatActivity.setState({ active: true }));
  expect(screen.getByRole("heading", { name: "Confirmation unresolved" })).toBeVisible();
});

it("reports what the bank has without recording it", async () => {
  openWindow();
  const requestRef = desk.getSnapshot().reference;
  const reader = { read: vi.fn(), close: vi.fn() };
  reader.read.mockResolvedValueOnce({ ok: false, missing: true, requestRef });
  expect(await checkOpenConfirmation(reader)).toContain("Riverside has no hold for this request");
  reader.read.mockResolvedValueOnce({ ok: true, requestRef, reference: "RVH-123456" });
  expect(await checkOpenConfirmation(reader)).toContain("has saved hold RVH-123456");
  reader.read.mockRejectedValueOnce(new Error("Action bridge unavailable."));
  expect(await checkOpenConfirmation(reader)).toContain("isn't answering");
  expect(reader.read).toHaveBeenCalledWith(BANKS[1], requestRef);
  expect(reader.close).toHaveBeenCalledTimes(3);
  expect(desk.getSnapshot().holds).toEqual([]);
  expect(desk.getSnapshot().uncertain).toBeTruthy();
});

it("ticks the offer stages only when every bank is answered, declined or timed out", () => {
  const { request, reference } = signedOff();
  const show = (responses: Comparison["responses"], limited = false) =>
    act(() =>
      comparison.board.setState({
        value: {
          startedAt: 0,
          request: request!,
          reference: reference!,
          remaining: 2,
          used: [],
          limited,
          responses,
        },
      }),
    );
  const answered = { status: "answered" as const, rows: [], reply: "" };
  const waiting = { status: "waiting" as const };
  const failed = (error: string) => ({ status: "error" as const, error });
  render(
    <TooltipProvider>
      <RequestTimeline />
    </TooltipProvider>,
  );
  const stage = (label: string) =>
    within(screen.getByRole("list", { name: "Stages" }))
      .getAllByRole("listitem")
      .find((li) => li.textContent!.includes(label))!.textContent;

  show({ northgate: waiting, riverside: waiting, hillview: waiting });
  expect(stage("Offers received")).toBe("Offers received0 of 3(not yet)");
  expect(stage("Ranked by code")).toBe("Ranked by code(not yet)");
  show({ northgate: answered, riverside: waiting, hillview: waiting });
  expect(stage("Offers received")).toBe("Offers received1 of 3(not yet)");
  expect(stage("Ranked by code")).toBe("Ranked by code1 of 3(not yet)");
  show({
    northgate: answered,
    riverside: failed("The user declined to contact Riverside."),
    hillview: failed("Hillview timed out."),
  });
  expect(stage("Offers received")).toBe("Offers received(done)");
  expect(stage("Ranked by code")).toBe("Ranked by code(done)");
  // Nobody answered, or the search was cut short: nothing was received.
  const none = failed("No reply");
  show({ northgate: none, riverside: none, hillview: none });
  expect(stage("Offers received")).toBe("Offers received(not yet)");
  show({ northgate: answered, riverside: waiting, hillview: waiting }, true);
  expect(stage("Offers received")).toBe("Offers received(not yet)");
});
