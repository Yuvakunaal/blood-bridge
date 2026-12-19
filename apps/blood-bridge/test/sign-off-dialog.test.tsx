// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SignOffDialog } from "../src/screens/SignOffDialog.js";

describe("10.6: the sign-off dialog and the Activity drawer", () => {
  it("closes the Activity drawer first, so its backdrop can't cancel sign-off", () => {
    const drawer = document.createElement("dialog");
    drawer.id = "assistant-activity";
    drawer.setAttribute("open", "");
    const close = vi.fn(() => drawer.removeAttribute("open"));
    drawer.close = close;
    document.body.append(drawer);
    render(
      <SignOffDialog
        open
        request={
          {
            id: "r1",
            recipient: "O-",
            units: 3,
            component: "red_cells",
            urgency: "urgent",
            neededBy: "2026-12-19T09:00:00.000Z",
          } as never
        }
        onConfirm={() => {}}
        onOpenChange={() => {}}
      />,
    );
    expect(close).toHaveBeenCalledOnce();
    expect(drawer.open).toBe(false);
    expect(screen.getByRole("dialog", { name: "Sign off this request?" })).toBeTruthy();
    drawer.remove();
  });
});
