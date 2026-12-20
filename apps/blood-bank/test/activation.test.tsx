// @vitest-environment jsdom
import { TooltipProvider } from "@bb/ui";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { pressedByPerson } from "../src/activation.js";
import { createBankApi } from "../src/bank/api.js";
import { bank } from "../src/bank.js";
import { startHoldWindow } from "../src/agent/write-window.js";
import { HoldsInbox } from "../src/screens/HoldsInbox.js";
import { apiFetch } from "./api-fetch.js";

/*
 * Safety rule: a hold is saved only from a person's press of Confirm hold, and decided
 * only from a person's press of Approve then "Approve hold", or Reject then "Reject hold".
 * Here every click is a script's (jsdom events are untrusted, like button.click() or
 * dispatchEvent in a real browser), so nothing may be written. The browser check
 * (check-conversations.py, scripted_clicks_write_nothing) does the same with real Chrome.
 */

let api: ReturnType<typeof apiFetch>;
const writes: string[] = [];
beforeAll(() =>
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") writes.push(`${method} ${String(input).split("/api")[1]}`);
    return api.fetch(input, init);
  }),
);
afterAll(() => vi.unstubAllGlobals());

it("treats only a trusted press with user activation as a person's", () => {
  expect(pressedByPerson({ isTrusted: false })).toBe(false);
  expect(pressedByPerson({ isTrusted: true })).toBe(true); // jsdom has no userActivation
  vi.stubGlobal("navigator", { userActivation: { isActive: false } });
  expect(pressedByPerson({ isTrusted: true })).toBe(false);
  vi.stubGlobal("navigator", { userActivation: { isActive: true } });
  expect(pressedByPerson({ isTrusted: true })).toBe(true);
  vi.unstubAllGlobals();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") writes.push(`${method} ${String(input).split("/api")[1]}`);
    return api.fetch(input, init);
  });
});

it("a script's click on Confirm hold saves nothing", async () => {
  api = apiFetch();
  writes.length = 0;
  const client = createBankApi({
    shortName: "Northgate",
    base: "http://localhost:8081/api/",
    fetch: api.fetch,
  });
  const mount = document.body.appendChild(document.createElement("div"));
  void startHoldWindow(
    {
      group: "O-",
      units: 2,
      neededBy: new Date(Date.now() + 3 * 3_600_000).toISOString(),
      requestRef: "BB-4M8XQ2",
    } as never,
    { callerOrigin: "http://127.0.0.1:8090" },
    { api: client, siteName: "Northgate Blood Centre", shortName: "Northgate", mount },
  );
  const confirm = await screen.findByRole("button", { name: "Confirm hold" });
  confirm.click();
  confirm.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  await userEvent.setup().click(confirm);
  await new Promise((r) => setTimeout(r, 50));
  expect(writes.filter((w) => w.startsWith("POST /holds") && w !== "POST /holds/check")).toEqual(
    [],
  );
  const held = (await (await api.fetch("http://localhost:8081/api/holds")).json()) as {
    pending: unknown[];
  };
  expect(held.pending).toEqual([]);
  expect(screen.getByRole("button", { name: "Confirm hold" })).toBeEnabled();
  mount.remove();
});

it("a script's clicks on Approve, Approve hold, Reject and Reject hold decide nothing", async () => {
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
  writes.length = 0;
  render(
    <TooltipProvider>
      <HoldsInbox />
    </TooltipProvider>,
  );
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Approve NGH-AAAAAB" }));
  // The dialog never opens for a script's click.
  expect(screen.queryByRole("button", { name: "Approve hold" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Reject NGH-AAAAAB" }));
  expect(screen.queryByRole("button", { name: "Reject hold" })).toBeNull();
  await new Promise((r) => setTimeout(r, 50));
  expect(writes).toEqual([]);
  const held = (await (await api.fetch("http://localhost:8081/api/holds")).json()) as {
    pending: { reference: string }[];
  };
  expect(held.pending.map((h) => h.reference)).toEqual(["NGH-AAAAAB"]);
});
