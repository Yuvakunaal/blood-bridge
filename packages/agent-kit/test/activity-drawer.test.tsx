// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ActivityDrawer, TraceContext, type ActivityTrace } from "../src/ActivityDrawer.js";

it("updates the activity list without copying raw trace details", () => {
  const trace: ActivityTrace = Object.assign(new EventTarget(), { spans: new Map(), events: [] });
  render(
    <TraceContext.Provider value={trace}>
      <ActivityDrawer />
    </TraceContext.Provider>,
  );
  expect(screen.getByText(/Ask the assistant a question/)).not.toBeNull();
  const span = {
    id: "s1",
    kind: "tool",
    tool: "website_get_stock",
    status: "running",
    startedAt: performance.now(),
    args: { note: "raw payload" },
  };
  const update = () =>
    act(() => {
      trace.spans.set(span.id, span);
      trace.events.push(span);
      trace.dispatchEvent(new Event("event"));
    });
  update();
  expect(screen.getByText("Read stock")).not.toBeNull();
  expect(screen.getByText("Running")).not.toBeNull();
  span.status = "error";
  update();
  expect(screen.getByText("Failed")).not.toBeNull();
  expect(screen.queryByText("Running")).toBeNull();
  expect(screen.getByText(/^\d{2}:\d{2}:\d{2}$/)).not.toBeNull();
  expect(document.body.textContent).not.toContain("raw payload");
});
