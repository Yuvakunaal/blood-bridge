// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { desk } from "../src/desk/store.js";
import { Details, NetworkFlow, bankFlow } from "../src/screens/NetworkFlow.js";
import { BANKS } from "../src/sites.js";

afterEach(() => {
  cleanup();
  desk.newRequest();
});

it("shows verified expiry dates as the rest of the desk does", () => {
  const item = bankFlow(BANKS[0]!, null, []);
  render(
    <Details
      item={{
        ...item,
        rows: [
          {
            group: "O-",
            units: 6,
            updatedAt: "2026-12-18T12:00:00Z",
            earliestExpiry: "2026-12-25",
          },
          { group: "O+", units: 0, updatedAt: "2026-12-18T12:00:00Z", earliestExpiry: null },
        ],
      }}
    />,
  );
  expect(screen.getByRole("cell", { name: "25 Dec 2026" })).toBeInTheDocument();
  expect(screen.getByRole("cell", { name: "—" })).toBeInTheDocument();
  expect(screen.queryByText(/\d{4}-\d{2}-\d{2}/)).toBeNull();
});

it("shows the request's due time with its year, across New Year too", () => {
  for (const [due, shown] of [
    [new Date(2026, 11, 23, 0, 53), "23 Dec 2026, 00:53"],
    [new Date(2027, 0, 1, 9, 5), "1 Jan 2027, 09:05"],
  ] as const) {
    desk.store.setState({
      request: {
        recipient: "O+",
        units: 4,
        component: "red_cells",
        urgency: "urgent",
        neededBy: due.toISOString(),
      },
    });
    render(<NetworkFlow />);
    expect(screen.getByText(`4 units O+ · urgent · due ${shown}`)).toBeInTheDocument();
    cleanup();
  }
});
