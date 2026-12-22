// @vitest-environment jsdom
import { Toaster, TooltipProvider } from "@bb/ui";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createBankApi } from "../src/bank/api.js";
import { bank } from "../src/bank.js";
import { BANK_CHANNEL } from "../src/bank/store.js";
import { HoldsInbox } from "../src/screens/HoldsInbox.js";
import { StockTable } from "../src/screens/StockTable.js";
import { apiFetch } from "./api-fetch.js";

// jsdom's simulated clicks are untrusted, so here they stand in for a person's press.
// activation.test.tsx checks that a script's click saves and approves nothing.
vi.mock("../src/activation.js", () => ({ pressedByPerson: () => true }));

/*
 * The bank's staff decide pending holds. Approve takes the units out of stock and the
 * stock table shows it at once; Reject frees them with a reason and leaves stock alone.
 */

let api: ReturnType<typeof apiFetch>;
beforeAll(() =>
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => api.fetch(input, init)),
);
afterAll(() => vi.unstubAllGlobals());

beforeEach(async () => {
  api = apiFetch();
  const client = createBankApi({
    shortName: "Northgate",
    base: "http://localhost:8081/api/",
    fetch: api.fetch,
  });
  await client.createHold({
    group: "O-",
    units: 2,
    neededBy: new Date(Date.now() + 3 * 3_600_000).toISOString(),
    requestRef: "BB-4M8XQ2",
    callerOrigin: "http://127.0.0.1:8090",
  });
  await bank.refresh();
});

const mount = () =>
  render(
    <TooltipProvider>
      <HoldsInbox />
      <StockTable />
      <Toaster />
    </TooltipProvider>,
  );

const stockRow = (group: string) =>
  within(screen.getByRole("table", { name: "" }).closest("section") ?? document.body)
    .getAllByRole("row")
    .find((r) => within(r).queryByText(group, { exact: true }))!;

it("lists each pending hold with group, units, needed-by and references", () => {
  mount();
  const table = screen.getByRole("table", { name: "Pending holds" });
  const row = within(table).getAllByRole("row")[1]!;
  expect(row).toHaveTextContent("NGH-AAAAAB");
  expect(row).toHaveTextContent("O−");
  expect(row).toHaveTextContent("BB-4M8XQ2");
  expect(within(row).getByRole("button", { name: "Approve NGH-AAAAAB" })).toBeInTheDocument();
  expect(within(row).getByRole("button", { name: "Reject NGH-AAAAAB" })).toBeInTheDocument();
  // Pending holds are counted on the stock board, not taken from it.
  expect(screen.getByText("2 held")).toBeInTheDocument();
});

it("Approve takes the units out of stock, and the stock table updates at once", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("button", { name: "Approve NGH-AAAAAB" }));
  const dialog = await screen.findByRole("dialog", { name: "Approve hold NGH-AAAAAB?" });
  expect(dialog).toHaveTextContent("6 → 4");
  expect(dialog).toHaveTextContent("NGB-ON-4000, NGB-ON-4001");
  await user.click(within(dialog).getByRole("button", { name: "Approve hold" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByText("Hold NGH-AAAAAB approved")).toBeInTheDocument();
  expect(screen.queryByRole("table", { name: "Pending holds" })).not.toBeInTheDocument();
  expect(screen.getByText("No holds waiting")).toBeInTheDocument();
  const decisions = screen.getByRole("list", { name: "Recent decisions" });
  expect(decisions).toHaveTextContent("NGH-AAAAAB");
  expect(decisions).toHaveTextContent("Approved");
  expect(bank.store.getState().rows[0]).toMatchObject({ group: "O-", units: 4, held: 0 });
  expect(within(stockRow("O−")).getByText("4")).toBeInTheDocument();
  expect(screen.queryByText("2 held")).not.toBeInTheDocument();
});

it("Reject needs a reason, frees the hold and leaves stock alone", async () => {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("button", { name: "Reject NGH-AAAAAB" }));
  const dialog = await screen.findByRole("dialog", { name: "Reject hold NGH-AAAAAB?" });
  await user.click(within(dialog).getByRole("button", { name: "Reject hold" }));
  expect(within(dialog).getByText(/Give Blood Bridge a reason/)).toBeInTheDocument();
  expect(api.calls.some((c) => c.path.endsWith("/reject"))).toBe(false);
  await user.click(
    within(dialog).getByRole("button", { name: "Units reserved for another patient." }),
  );
  await user.click(within(dialog).getByRole("button", { name: "Reject hold" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByText("Hold NGH-AAAAAB rejected")).toBeInTheDocument();
  const decisions = screen.getByRole("list", { name: "Recent decisions" });
  expect(decisions).toHaveTextContent("Rejected");
  expect(decisions).toHaveTextContent("Units reserved for another patient.");
  expect(bank.store.getState().rows[0]).toMatchObject({ group: "O-", units: 6, held: 0 });
});

it("a form submit never rejects, even one the browser counts as trusted", async () => {
  // Here every event counts as a person's press (see the mock above), as the submit event
  // of a script's requestSubmit() does in a browser with recent user activation.
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("button", { name: "Reject NGH-AAAAAB" }));
  const dialog = await screen.findByRole("dialog", { name: "Reject hold NGH-AAAAAB?" });
  await user.type(within(dialog).getByRole("textbox", { name: "Reason" }), "Scripted attempt");
  dialog.querySelector("form")!.requestSubmit();
  await new Promise((r) => setTimeout(r, 50));
  expect(api.calls.some((c) => c.path.endsWith("/reject"))).toBe(false);
  expect(screen.getByRole("dialog", { name: "Reject hold NGH-AAAAAB?" })).toBeInTheDocument();
});

it("refuses in the dialog when stock no longer covers a hold, and still offers Reject", async () => {
  const user = userEvent.setup();
  mount();
  await bank.editStock("O-", { units: 1, earliestExpiry: "2099-01-01" });
  expect(await screen.findByText("Only 1 in stock")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Approve NGH-AAAAAB" }));
  const dialog = await screen.findByRole("dialog", { name: "Approve hold NGH-AAAAAB?" });
  expect(within(dialog).getByText("Only 1 in stock, 2 needed")).toBeInTheDocument();
  expect(dialog).not.toHaveTextContent(/→|leave Northgate|Units released/);
  const approve = within(dialog).getByRole("button", { name: "Approve hold" });
  expect(approve).toBeDisabled();
  expect(approve).toHaveAccessibleDescription("Only 1 in stock, 2 needed");
  await user.click(approve);
  expect(api.calls.some((c) => c.path.endsWith("/approve"))).toBe(false);

  await user.click(within(dialog).getByRole("button", { name: "Reject instead" }));
  const reject = await screen.findByRole("dialog", { name: "Reject hold NGH-AAAAAB?" });
  // Opening it rejects nothing: a reason and a second press are still needed.
  expect(api.calls.some((c) => c.path.endsWith("/reject"))).toBe(false);
  await user.click(
    within(reject).getByRole("button", { name: "Units reserved for another patient." }),
  );
  await user.click(within(reject).getByRole("button", { name: "Reject hold" }));
  const decisions = await screen.findByRole("list", { name: "Recent decisions" });
  expect(decisions).toHaveTextContent("Rejected");
  expect(bank.store.getState().rows[0]).toMatchObject({ group: "O-", units: 1, held: 0 });
});

it("says none is in stock, and enables Approve once stock covers the hold", async () => {
  const user = userEvent.setup();
  mount();
  await bank.editStock("O-", { units: 0, earliestExpiry: null });
  await user.click(await screen.findByRole("button", { name: "Approve NGH-AAAAAB" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("None in stock, 2 needed")).toBeInTheDocument();
  await bank.editStock("O-", { units: 2, earliestExpiry: "2099-01-01" });
  await waitFor(() => expect(dialog).toHaveTextContent("2 → 0"));
  expect(within(dialog).getByRole("button", { name: "Approve hold" })).toBeEnabled();
  expect(within(dialog).queryByRole("button", { name: "Reject instead" })).toBeNull();
});

it("shows the server's reason when stock drops before this page hears of it", async () => {
  const user = userEvent.setup();
  mount();
  // Another device edits the stock: this page still shows 6 when Approve is pressed.
  const other = createBankApi({
    shortName: "Northgate",
    base: "http://localhost:8081/api/",
    fetch: api.fetch,
  });
  const { stockVersion } = bank.store.getState();
  const edited = await other.editStock("O-", {
    units: 1,
    earliestExpiry: "2099-01-01",
    expectedVersion: stockVersion,
  });
  expect(edited.ok).toBe(true);
  await user.click(screen.getByRole("button", { name: "Approve NGH-AAAAAB" }));
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Approve hold" }));
  expect(
    await within(dialog).findByText(
      "Only 1 unit of O− is in stock, so hold NGH-AAAAAB for 2 can't be approved. Edit the stock or reject the hold.",
    ),
  ).toBeInTheDocument();
});

// "message" is another tab of the bank saying it decided: a tab in view beside this one
// gets no focus or visibility event at all.
it.each([
  ["Approve", "focus"],
  ["Approve", "visibilitychange"],
  ["Approve", "message"],
  ["Reject", "focus"],
  ["Reject", "visibilitychange"],
  ["Reject", "message"],
])("closes an open %s dialog when another tab decides the hold, on %s", async (label, signal) => {
  const user = userEvent.setup();
  mount();
  const stop = bank.watch();
  await user.click(screen.getByRole("button", { name: `${label} NGH-AAAAAB` }));
  await screen.findByRole("dialog", { name: `${label} hold NGH-AAAAAB?` });
  // The other tab approves through its own page: this tab hears nothing until focus.
  const other = createBankApi({
    shortName: "Northgate",
    base: "http://localhost:8081/api/",
    fetch: api.fetch,
  });
  expect((await other.approveHold("NGH-AAAAAB")).ok).toBe(true);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  const decisions = () => api.calls.filter((c) => /\/(approve|reject)$/.test(c.path)).length;
  expect(decisions()).toBe(1);

  if (signal === "message") {
    const channel = new BroadcastChannel(BANK_CHANNEL);
    channel.postMessage("changed");
    channel.close();
  } else (signal === "focus" ? window : document).dispatchEvent(new Event(signal));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(
    (await screen.findAllByText("Hold NGH-AAAAAB is already approved")).length,
  ).toBeGreaterThan(0);
  expect(screen.getByText("No holds waiting")).toBeInTheDocument();
  expect(decisions()).toBe(1);
  stop();
});

it("keeps the dialog open while its hold is still pending", async () => {
  const user = userEvent.setup();
  mount();
  const stop = bank.watch();
  await user.click(screen.getByRole("button", { name: "Approve NGH-AAAAAB" }));
  await screen.findByRole("dialog");
  const reads = api.calls.length;
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => expect(api.calls.length).toBeGreaterThan(reads));
  await bank.refresh();
  expect(screen.getByRole("dialog", { name: "Approve hold NGH-AAAAAB?" })).toBeInTheDocument();
  stop();
});

it.each(["approve", "reject"] as const)(
  "tells the bank's other tabs once when staff %s a hold, and not when it fails",
  async (decision) => {
    const stop = bank.watch();
    const heard = vi.fn();
    const other = new BroadcastChannel(BANK_CHANNEL);
    other.onmessage = heard;
    const decide = (reference: string) =>
      decision === "approve"
        ? bank.approveHold(reference)
        : bank.rejectHold(reference, "Stock count is being checked.");
    expect((await decide("NGH-ZZZZZZ")).ok).toBe(false);
    expect((await decide("NGH-AAAAAB")).ok).toBe(true);
    await waitFor(() => expect(heard).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(heard).toHaveBeenCalledTimes(1);
    other.close();
    stop();
  },
);
