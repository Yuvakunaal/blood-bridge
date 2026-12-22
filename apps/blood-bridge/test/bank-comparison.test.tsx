// @vitest-environment jsdom
import { STALE_AFTER_MINUTES } from "@bb/blood-rules";
import { TooltipProvider } from "@bb/ui";
import { chatActivity } from "@bb/agent-kit";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Comparison } from "../src/desk/comparison.js";
import { desk } from "../src/desk/store.js";
import { BankComparison } from "../src/screens/BankComparison.js";

afterEach(() => {
  desk.newRequest();
  chatActivity.setState({ demo: false, hinglish: false });
});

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

describe("a card without a Reserve button says why", () => {
  const HOUR = 3_600_000;
  type Units = { "O+"?: number; "O-"?: number };
  /** O+ request for `units`, needed in 3 h. `days`: when that bank's units expire. */
  function show(
    units: number,
    stock: Record<"riverside" | "northgate" | "hillview", Units>,
    change: (state: Comparison) => void = () => {},
    days: Partial<Record<string, number>> = {},
  ) {
    const state = snapshot();
    state.request = { ...state.request, recipient: "O+", units };
    state.remaining = units;
    for (const [id, groups] of Object.entries(stock))
      state.responses[id] = {
        status: "answered",
        reply: "",
        rows: (["O+", "O-"] as const).map((group) => ({
          group,
          units: groups[group] ?? 0,
          earliestExpiry: groups[group]
            ? new Date(Date.now() + (days[id] ?? 10) * 24 * HOUR).toISOString().slice(0, 10)
            : null,
          updatedAt: new Date(Date.now() - 120000).toISOString(),
        })),
      };
    change(state);
    render(
      <TooltipProvider>
        <BankComparison state={state} />
      </TooltipProvider>,
    );
    return (name: RegExp) => within(screen.getByRole("region", { name }));
  }
  const buttons = () => screen.queryAllByRole("button").map((b) => b.textContent);

  it("has 3 of 4 while another bank covers all 4 (the live QA case)", () => {
    const stock = {
      riverside: { "O+": 5 },
      northgate: { "O+": 8 },
      hillview: { "O+": 2, "O-": 1 },
    };
    const card = show(4, stock);
    expect(
      card(/Hillview/).getByText(
        "Has 3 of 4. Riverside can cover all 4, so a partial hold isn't offered here.",
      ),
    ).toBeVisible();
    expect(buttons()).toEqual(["Reserve 4 at Riverside", "Reserve 4 at Northgate"]);
    expect(card(/Riverside/).queryByText(/Has \d+ of/)).toBeNull();
  });

  it("says so in Hinglish", () => {
    chatActivity.setState({ hinglish: true });
    const card = show(4, { riverside: { "O+": 5 }, northgate: {}, hillview: { "O+": 3 } });
    expect(
      card(/Hillview/).getByText(
        "4 mein se 3 units hain. Riverside poore 4 de sakta hai, isliye yahan partial hold nahi hai.",
      ),
    ).toBeVisible();
    expect(card(/Northgate/).getByText("Koi compatible unit nahi hai.")).toBeVisible();
  });

  it("is left out of a split that covers the request", () => {
    const card = show(9, { riverside: { "O+": 8 }, northgate: { "O+": 6 }, hillview: { "O+": 2 } });
    expect(
      card(/Hillview/).getByText("Has 2 of 9. The split covers all 9 without it."),
    ).toBeVisible();
    expect(buttons()).toEqual(["Reserve 8 at Riverside", "Reserve 1 at Northgate"]);
  });

  it("every bank with stock gets a partial hold when all are short, so no reason is needed", () => {
    const card = show(9, { riverside: { "O+": 3 }, northgate: { "O+": 2 }, hillview: {} });
    expect(buttons()).toEqual(["Reserve 3 at Riverside", "Reserve 2 at Northgate"]);
    expect(screen.queryByText(/^Has/)).toBeNull();
    expect(card(/Hillview/).getByText("No compatible units.")).toBeVisible();
  });

  it("counts what is still needed after a first hold", () => {
    const stock = { riverside: { "O+": 2 }, northgate: { "O+": 6 }, hillview: { "O+": 1 } };
    const card = show(4, stock, (s) => Object.assign(s, { remaining: 2, used: ["riverside"] }));
    expect(
      card(/Hillview/).getByText(
        "Has 1 of the 2 still needed. Northgate can cover both, so a partial hold isn't offered here.",
      ),
    ).toBeVisible();
    expect(card(/Riverside/).getByRole("button")).toHaveAttribute("aria-disabled", "true");
  });

  it("names expiry, a finished request, a stopped check and the demo", () => {
    const stock = { riverside: { "O+": 5 }, northgate: { "O+": 6 }, hillview: { "O+": 3 } };
    const expired = show(4, stock, undefined, { hillview: -1 });
    expect(expired(/Hillview/).getByText("Its units expire before they are needed.")).toBeVisible();
    cleanup();
    const done = show(4, stock, (s) => Object.assign(s, { remaining: 0, used: ["riverside"] }));
    expect(done(/Hillview/).getByText("This request needs no more units.")).toBeVisible();
    cleanup();
    const stopped = show(4, stock, (s) => Object.assign(s, { limited: true }));
    expect(stopped(/Hillview/).getByText(/^The stock check didn't finish/)).toBeVisible();
    cleanup();
    chatActivity.setState({ demo: true });
    show(4, stock);
    expect(screen.getAllByText("The guided demo stops before a hold.")).toHaveLength(3);
    expect(buttons()).toEqual([]);
  });

  it("waits quietly while replies are still coming, and keeps a late bank's own reason", () => {
    const stock = { riverside: { "O+": 5 }, northgate: { "O+": 6 }, hillview: { "O+": 3 } };
    show(4, stock, (s) => {
      s.responses.riverside = { status: "waiting" };
    });
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for replies.");
    expect(screen.queryByText(/partial hold/)).toBeNull();
    cleanup();
    const card = show(4, stock, (s) => {
      s.request.neededBy = new Date(Date.now() + 40 * 60000).toISOString();
    });
    expect(card(/Hillview/).getByText(/Arrival would be \d+ min late/)).toBeVisible();
    expect(card(/Hillview/).queryByText(/Has 3 of 4/)).toBeNull();
  });
});
