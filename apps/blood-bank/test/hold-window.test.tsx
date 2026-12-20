// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createBankApi } from "../src/bank/api.js";
import { requestHoldAction } from "../src/agent/hold-actions.js";
import { startHoldWindow } from "../src/agent/write-window.js";
import { apiFetch } from "./api-fetch.js";

// jsdom's simulated clicks are untrusted, so here they stand in for a person's press.
// activation.test.tsx checks that a script's click saves and approves nothing.
vi.mock("../src/activation.js", () => ({ pressedByPerson: () => true }));

/*
 * request_hold's window on Northgate's origin: the bank's code refuses short stock before
 * any form, the window shows exactly what will be held, Confirm hold saves a pending hold
 * and returns only its reference, and Cancel saves nothing.
 */

const DESK = "http://127.0.0.1:8090";
let api: ReturnType<typeof apiFetch>;
let bankApi: ReturnType<typeof createBankApi>;
let mount: HTMLElement;

beforeAll(() =>
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => api.fetch(input, init)),
);
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  api = apiFetch();
  bankApi = createBankApi({
    shortName: "Northgate",
    base: "http://localhost:8081/api/",
    fetch: api.fetch,
  });
  document.body.innerHTML = "";
  mount = document.body.appendChild(document.createElement("div"));
});

const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const request = (extra: Record<string, unknown> = {}) => ({
  group: "O-",
  units: 2,
  neededBy: inHours(3),
  requestRef: "BB-4M8XQ2",
  ...extra,
});
const open = (args = request()) =>
  startHoldWindow(
    args as never,
    { callerOrigin: DESK },
    {
      api: bankApi,
      siteName: "Northgate Blood Centre",
      shortName: "Northgate",
      mount,
    },
  );
const pending = async () =>
  ((await (await api.fetch("http://localhost:8081/api/holds")).json()) as { pending: unknown[] })
    .pending;

describe("the hold window", () => {
  it("refuses with Northgate's reason before any form when stock is short", async () => {
    const result = await open(request({ units: 7 }));
    expect(result).toEqual({
      ok: false,
      reason: "Not enough O− at Northgate Blood Centre: 6 units in stock, and 7 were asked for.",
    });
    expect(mount).toBeEmptyDOMElement();
    expect(await pending()).toEqual([]);
  });

  it("shows what will be held, and Confirm hold saves a pending hold", async () => {
    const user = userEvent.setup();
    const done = open();
    const heading = await screen.findByRole("heading", { name: "Hold 2 units of O− red cells?" });
    await waitFor(() => expect(heading).toHaveFocus());
    const summary = screen.getByLabelText("What you are confirming");
    expect(within(summary).getByText("O−")).toBeInTheDocument();
    expect(within(summary).getByText("BB-4M8XQ2")).toBeInTheDocument();
    expect(summary).toHaveTextContent("Free now6 of 6 in stock");
    expect(
      screen.getByText(/The assistant on 127\.0\.0\.1:8090 asked Northgate/),
    ).toBeInTheDocument();
    // No personal detail fields: nothing to type.
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    // Why this confirmation is needed, in one line (7).
    expect(
      screen.getByText(
        /Asked because .+ saves a hold only when you confirm it here, on its own site\./,
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Confirm hold" }));
    const result = await done;
    expect(result).toEqual({
      ok: true,
      reference: "NGH-AAAAAB",
      status: "pending",
      group: "O-",
      units: 2,
      neededBy: expect.any(String),
      requestRef: "BB-4M8XQ2",
      summary:
        "Hold NGH-AAAAAB for 2 units of O− red cells, waiting for Northgate staff to approve it.",
      note: expect.stringContaining("Northgate staff approve it on their staff page"),
    });
    expect(await screen.findByText("NGH-AAAAAB")).toBeInTheDocument();
    expect(screen.getByText("Waiting for Northgate staff")).toBeInTheDocument();
    expect(await pending()).toHaveLength(1);
    expect(api.calls.find((c) => c.method === "POST" && c.path === "/api/holds")).toMatchObject({
      body: { ...request(), neededBy: expect.any(String), callerOrigin: DESK },
    });
  });

  it("Cancel saves nothing and says so", async () => {
    const user = userEvent.setup();
    const done = open();
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await done).toEqual({
      ok: false,
      reason: "The coordinator cancelled in Northgate's window. No hold was placed.",
    });
    expect(screen.getByText(/No hold was placed/)).toBeInTheDocument();
    expect(await pending()).toEqual([]);
  });

  it("keeps the window open with the reason when saving is refused", async () => {
    const user = userEvent.setup();
    const done = open();
    await screen.findByRole("button", { name: "Confirm hold" });
    // Another request takes the stock while the coordinator reads the window.
    await bankApi.createHold({
      ...request({ units: 5, requestRef: "BB-7K2Q9D" }),
      callerOrigin: DESK,
    });
    await user.click(screen.getByRole("button", { name: "Confirm hold" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not enough O− at Northgate Blood Centre: 1 of the 6 units in stock is free (5 held for other requests), and 2 were asked for.",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await done).toEqual({
      ok: false,
      reason: "The coordinator cancelled in Northgate's window. No hold was placed.",
    });
  });
});

it("the shared action opens the window chunk and returns the same result", async () => {
  const user = userEvent.setup();
  const action = requestHoldAction({
    api: bankApi,
    callers: [DESK],
    accent: "#24292f",
    siteName: "Northgate Blood Centre",
    shortName: "Northgate",
  });
  const done = action.execute(request(), { callerOrigin: DESK }) as Promise<{ ok: boolean }>;
  await user.click(await screen.findByRole("button", { name: "Confirm hold" }));
  expect(await done).toMatchObject({ ok: true, reference: "NGH-AAAAAB" });
  await waitFor(async () => expect(await pending()).toHaveLength(1));
});
it("confirms both groups in one window", async () => {
  const done = open(request({ group: "B-", additional: [{ group: "O-", units: 1 }] }));
  expect(await screen.findByText(/2 units of B−/)).toBeInTheDocument();
  expect(screen.getByText(/1 unit of O−/)).toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button", { name: "Confirm hold" }));
  expect(await done).toMatchObject({
    ok: true,
    units: 3,
    lines: [{ group: "B-" }, { group: "O-" }],
  });
  expect(await pending()).toHaveLength(2);
});
