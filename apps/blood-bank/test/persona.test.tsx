// @vitest-environment jsdom
import { TooltipProvider } from "@bb/ui";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { App } from "../src/App.js";
import { apiFetch } from "./api-fetch.js";

beforeAll(() => vi.stubGlobal("fetch", apiFetch().fetch));
afterAll(() => vi.unstubAllGlobals());

it("defaults to staff and honours a coordinator choice after remount", async () => {
  const user = userEvent.setup();
  const mount = () =>
    render(
      <TooltipProvider>
        <App />
      </TooltipProvider>,
    );
  const app = mount();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("staff desk");
  await user.click(screen.getByRole("button", { name: /Hospital coordinator/ }));
  expect(location.search).toBe("?persona=coordinator");
  app.unmount();
  mount();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("stock board");
  await user.click(screen.getByRole("button", { name: /Blood bank staff/ }));
  expect(location.search).toBe("?persona=staff");
});
