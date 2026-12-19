// @vitest-environment jsdom
import { Toaster, TooltipProvider } from "@bb/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { bank } from "../src/bank.js";
import { StockTable } from "../src/screens/StockTable.js";
import { apiFetch } from "./api-fetch.js";

/*
 * Staff edit the live stock board. The change is saved to the bank's database through its
 * API, so Blood Bridge reads it on its next stock read.
 */

let api: ReturnType<typeof apiFetch>;
beforeAll(() => {
  // A fresh database per test, behind the page's one fetch.
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => api.fetch(input, init));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  api = apiFetch();
  await bank.refresh();
});

const mount = (canEdit: boolean) =>
  render(
    <TooltipProvider>
      <StockTable canEdit={canEdit} />
      <Toaster />
    </TooltipProvider>,
  );

const rowOf = (group: string) =>
  screen.getAllByRole("row").find((r) => within(r).queryByText(group, { exact: true }))!;

it("staff edit a group's units and expiry, and the board shows it at once", async () => {
  const user = userEvent.setup();
  mount(true);
  expect(within(rowOf("O−")).getByText("6")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Edit O− stock" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit O− stock" });
  const units = within(dialog).getByLabelText("Units in stock");
  await user.clear(units);
  await user.type(units, "9");
  const expiry = within(dialog).getByLabelText("Earliest expiry");
  await user.clear(expiry);
  await user.type(expiry, "2099-01-15");
  await user.click(within(dialog).getByRole("button", { name: "Save stock" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(within(rowOf("O−")).getByText("9")).toBeInTheDocument();
  expect(await screen.findByText("O− stock saved")).toBeInTheDocument();
  expect(api.calls.at(-1)).toMatchObject({
    method: "PUT",
    path: "/api/stock/O-",
    body: { units: 9, earliestExpiry: "2099-01-15", expectedVersion: 1 },
  });
  expect(screen.getByText("v2")).toBeInTheDocument();
});

it("shows the server's reason and keeps the dialog open when a value is refused", async () => {
  const user = userEvent.setup();
  mount(true);
  await user.click(screen.getByRole("button", { name: "Edit B− stock" }));
  const dialog = await screen.findByRole("dialog");
  const expiry = within(dialog).getByLabelText("Earliest expiry");
  await user.clear(expiry);
  await user.type(expiry, "2020-01-01");
  await user.click(within(dialog).getByRole("button", { name: "Save stock" }));
  expect(
    await within(dialog).findByText(
      "That expiry date has passed. Expired units can't be in stock.",
    ),
  ).toBeInTheDocument();
  expect(bank.store.getState().rows.find((r) => r.group === "B-")?.units).toBe(2);
  expect(api.calls.filter((c) => c.method === "PUT")).toHaveLength(1);
});

it("the coordinator persona sees the board with no edit buttons", () => {
  mount(false);
  expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
  expect(screen.getAllByRole("row")).toHaveLength(9);
});
