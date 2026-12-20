// @vitest-environment jsdom
import { TooltipProvider } from "@bb/ui";
import { act, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ChatChoices } from "../src/screens/ChatChoices.js";
import { desk } from "../src/desk/store.js";

/*
 * A bank's receipt can record a hold after the turn has ended (the visitor confirmed in
 * Northgate's window late). The next steps follow the desk, not the turn.
 */
it("swaps Reserve for Check hold status when a hold is recorded after the turn", () => {
  desk.newRequest();
  desk.draftRequest({
    group: "O+",
    units: 2,
    urgency: "urgent",
    neededBy: new Date(Date.now() + 3 * 3600000).toISOString(),
  });
  desk.signOff(desk.getSnapshot().version);
  desk.recordOffer({
    bankId: "northgate",
    bankName: "Northgate Blood Centre",
    group: "O+",
    unitsAvailable: 16,
    earliestExpiry: new Date(Date.now() + 7 * 86400000).toISOString(),
    travelMinutes: 35,
    updatedAt: new Date().toISOString(),
  });
  render(
    <TooltipProvider>
      <ChatChoices />
    </TooltipProvider>,
  );
  expect(screen.getByRole("button", { name: "Reserve 2 units at Northgate" })).toBeInTheDocument();
  const { reference: requestRef, request } = desk.getSnapshot();
  act(() => {
    desk.prepareHold({ purpose: "reserve" });
    desk.recordHold("northgate", {
      ok: true,
      reference: "NGH-GST8C2",
      requestRef,
      status: "pending",
      group: "O+",
      units: 2,
      neededBy: request!.neededBy,
    });
  });
  expect(screen.getByRole("button", { name: "Check hold status" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reserve 2 units at Northgate" })).toBeNull();
  // And code refuses a second reserve for the same request.
  expect(desk.prepareHold({ purpose: "reserve" })).toMatchObject({ ok: false });
  act(() => {
    desk.newRequest();
  });
});
