// @vitest-environment jsdom
import { STALE_AFTER_MINUTES } from "@bb/blood-rules";
import { TooltipProvider } from "@bb/ui";
import { render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { Comparison } from "../src/desk/comparison.js";
import { desk } from "../src/desk/store.js";
import { BankComparison } from "../src/screens/BankComparison.js";

afterEach(() => desk.newRequest());

function snapshot() {
  desk.newRequest();
  const now = Date.now();
  desk.draftRequest({
    group: "O-",
    units: 4,
    urgency: "urgent",
    neededBy: new Date(now + 10800000).toISOString(),
  });
  desk.signOff(desk.getSnapshot().version);
  const { request, reference } = desk.getSnapshot();
  const response = (age: number) => ({
    status: "answered" as const,
    reply: "Duplicate stock sentence",
    rows: [
      {
        group: "O-" as const,
        units: 6,
        earliestExpiry: new Date(now + 864000000).toISOString().slice(0, 10),
        updatedAt: new Date(now - age * 60000).toISOString(),
      },
    ],
  });
  const state: Comparison = {
    request: request!,
    reference: reference!,
    remaining: 4,
    used: [],
    limited: false,
    startedAt: 0,
    responses: {
      riverside: response(2),
      northgate: response(STALE_AFTER_MINUTES),
      hillview: response(STALE_AFTER_MINUTES + 1),
    },
  };
  return state;
}

it("shows one labelled stock snapshot per bank and warns only past the ranking cutoff", () => {
  const state = snapshot();
  render(
    <TooltipProvider>
      <BankComparison state={state} />
    </TooltipProvider>,
  );
  expect(screen.queryByText("Duplicate stock sentence")).toBeNull();
  expect(screen.getAllByText("6 units · O−")).toHaveLength(3);
  expect(screen.getAllByText("Stock may be out of date")).toHaveLength(1);
  expect(
    within(screen.getByRole("region", { name: /Hillview/ })).getByText("Stock may be out of date"),
  ).toBeVisible();
  expect(screen.getAllByRole("heading", { level: 3 })[0]).toHaveTextContent("Riverside");
  expect(screen.getAllByText("Best match")).toHaveLength(1);
});

it("does not rank a declined bank or invent a stock figure", () => {
  const state = snapshot();
  state.responses.riverside = { status: "error", error: "declined to contact Riverside" };
  render(
    <TooltipProvider>
      <BankComparison state={state} />
    </TooltipProvider>,
  );
  const card = within(screen.getByRole("region", { name: /Riverside/ }));
  expect(card.getByText("Not asked")).toBeVisible();
  expect(card.queryByText("Best match")).toBeNull();
  expect(card.queryByRole("button")).toBeNull();
  expect(card.queryByText(/units ·/)).toBeNull();
});

it("offers to hold what is available when every bank together is short", () => {
  const state = snapshot();
  const { riverside } = state.responses;
  if (riverside?.status !== "answered") throw Error("fixture");
  riverside.rows[0]!.units = 2;
  for (const id of ["northgate", "hillview"])
    state.responses[id] = { status: "error", error: "No reply" };
  render(
    <TooltipProvider>
      <BankComparison state={state} />
    </TooltipProvider>,
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    "Not enough stock for the whole request. Available to hold now: Riverside 2 O−. 2 units still needed.",
  );
  expect(screen.getByRole("button", { name: "Reserve 2 at Riverside" })).toBeEnabled();
});
