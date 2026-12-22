// @vitest-environment jsdom
import { STALE_AFTER_MINUTES } from "@bb/blood-rules";
import { TooltipProvider } from "@bb/ui";
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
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
  expect(screen.getAllByText(/stock may be out of date/)).toHaveLength(1);
  expect(
    within(screen.getByRole("region", { name: /Hillview/ })).getByText(
      "O− stock may be out of date",
    ),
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

describe("the out-of-date warning follows the offer, as the ranking does", () => {
  const FRESH = 2;
  const OLD = 240;
  type Stock = [group: "O+" | "O-", units: number, age: number][];
  /** O+ request of `units`, with each bank's stock. Banks not named gave no reply. */
  function show(units: number, stock: Partial<Record<string, Stock>>) {
    const state = snapshot();
    const now = Date.now();
    state.request = { ...state.request, recipient: "O+", units };
    state.remaining = units;
    for (const id of ["northgate", "riverside", "hillview"])
      state.responses[id] = stock[id]
        ? {
            status: "answered",
            reply: "",
            rows: stock[id].map(([group, n, age]) => ({
              group,
              units: n,
              earliestExpiry: new Date(now + 864000000).toISOString().slice(0, 10),
              updatedAt: new Date(now - age * 60000).toISOString(),
            })),
          }
        : { status: "error", error: "No reply" };
    render(
      <TooltipProvider>
        <BankComparison state={state} />
      </TooltipProvider>,
    );
    return (name: RegExp) => within(screen.getByRole("region", { name }));
  }
  const NOTE = "Not used, may be out of date";

  it("single bank, stale group unused: Best match, no warning, a quiet note on the row", () => {
    const card = show(4, {
      riverside: [
        ["O+", 6, FRESH],
        ["O-", 5, OLD],
      ],
      hillview: [
        ["O+", 6, FRESH],
        ["O-", 1, FRESH],
      ],
    });
    expect(card(/Riverside/).getByText("Best match")).toBeVisible();
    expect(screen.queryByText(/stock may be out of date/)).toBeNull();
    expect(screen.getAllByText(NOTE)).toHaveLength(1);
    expect(card(/Riverside/).getByText(NOTE).parentElement).toHaveTextContent(/^O− · /);
  });

  it("single bank, stale group used: the warning names it and the fresh bank is Best match", () => {
    const card = show(4, {
      riverside: [
        ["O+", 6, OLD],
        ["O-", 5, FRESH],
      ],
      hillview: [
        ["O+", 6, FRESH],
        ["O-", 1, FRESH],
      ],
    });
    expect(card(/Riverside/).getByText("O+ stock may be out of date")).toBeVisible();
    expect(card(/Hillview/).getByText("Best match")).toBeVisible();
    expect(screen.getAllByText(/stock may be out of date/)).toHaveLength(1);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("split, stale group unused: no warning on either bank", () => {
    const card = show(7, {
      riverside: [
        ["O+", 3, FRESH],
        ["O-", 3, OLD],
      ],
      hillview: [["O+", 4, FRESH]],
    });
    expect(screen.getByRole("status")).toHaveTextContent("Split across banks");
    expect(screen.queryByText(/stock may be out of date/)).toBeNull();
    expect(card(/Riverside/).getByText(NOTE)).toBeVisible();
  });

  it("split, stale groups used: each is named on its own bank's card", () => {
    const card = show(10, {
      riverside: [
        ["O+", 3, OLD],
        ["O-", 3, OLD],
      ],
      hillview: [["O+", 4, FRESH]],
    });
    expect(screen.getByRole("status")).toHaveTextContent("Split across banks");
    expect(card(/Riverside/).getByText("O+ and O− stock may be out of date")).toBeVisible();
    expect(screen.getAllByText(/stock may be out of date/)).toHaveLength(1);
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
