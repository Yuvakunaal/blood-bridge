// @vitest-environment jsdom
import { TooltipProvider } from "@bb/ui";
import { render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { App } from "../src/App.js";
import { apiFetch } from "./api-fetch.js";

/*
 * Northgate's site has one role: it always opens as the staff page. Old links that
 * carried ?persona=staff or ?persona=coordinator open the same page at the root URL.
 */

beforeAll(() => vi.stubGlobal("fetch", apiFetch().fetch));
afterAll(() => vi.unstubAllGlobals());

const mount = () =>
  render(
    <TooltipProvider>
      <App />
    </TooltipProvider>,
  );

it.each(["/", "/?persona=staff", "/?persona=coordinator"])(
  "%s opens the staff page, with holds, editable stock and the assistant",
  async (path) => {
    history.replaceState(null, "", path);
    mount();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Northgate Blood Centre: staff desk",
    );
    expect(location.pathname + location.search).toBe("/");
    expect(screen.getByRole("region", { name: /Holds waiting for approval/ })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Edit O− stock" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Assistant/ })).toBeInTheDocument();
  },
);

it("the header has no link to Blood Bridge", () => {
  history.replaceState(null, "", "/");
  mount();
  const header = screen.getAllByRole("banner")[0]!;
  expect(within(header).getByText("Northgate Blood Centre")).toBeInTheDocument();
  expect(within(header).getAllByRole("group")).toEqual([
    within(header).getByRole("group", { name: "Theme" }),
  ]);
  expect(within(header).queryByText(/Hospital coordinator|Open Blood Bridge/)).toBeNull();
  expect(within(header).queryAllByRole("link")).toEqual([]);
});

it("keeps other query parameters when dropping the old one", () => {
  history.replaceState(null, "", "/?persona=coordinator&x=1");
  mount();
  expect(location.search).toBe("?x=1");
});
