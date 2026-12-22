// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Details, bankFlow } from "../src/screens/NetworkFlow.js";
import { BANKS } from "../src/sites.js";

afterEach(cleanup);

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
