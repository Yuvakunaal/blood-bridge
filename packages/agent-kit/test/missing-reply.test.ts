// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { installTurnGuard } from "../src/turn-guard.js";
import type { RuntimeEngine } from "../src/runtime-types.js";

it("answers repeated messages after the runtime removes a protocol-only reply", async () => {
  const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
  try {
    const mount = document.createElement("div");
    mount.innerHTML =
      '<div class="ns-inputbar"></div><div id="ns-msgs"><div class="ns-msg user">Draft</div><div class="ns-msg bot">Earlier reply</div><div class="ns-msg user">Draft</div></div>';
    const engine = {
      _makeCtx: () => ({
        llm: { chat: vi.fn() },
        actions: {
          execute: async () => [
            { action: "desk#draft_request", status: "succeeded", result: { ok: true, version: 2 } },
          ],
        },
      }),
      runTurn: vi.fn(),
    };
    engine.runTurn
      .mockImplementationOnce(async () => {
        await engine._makeCtx().actions.execute();
        return { text: '{"Mode":"Determine","Name":"desk"}' };
      })
      .mockResolvedValueOnce({ text: "" });
    installTurnGuard(engine as unknown as RuntimeEngine, undefined, mount);
    await engine.runTurn("Draft");
    mount.querySelector<HTMLElement>(".ns-inputbar")!.dataset.turnActive = "false";
    await Promise.resolve();
    expect(mount.querySelector("#ns-msgs")!.lastElementChild?.textContent).toContain("version 2");
    expect(debug).toHaveBeenCalledWith(
      expect.any(String),
      0,
      "fallback: no rendered assistant text",
    );
    const next = await engine.runTurn("Draft");
    expect(next.text).toContain("I didn't save a draft");
    expect(next.text).not.toContain("version 2");
    expect(debug).toHaveBeenCalledWith(expect.any(String), 0, "fallback: draft not confirmed");
  } finally {
    debug.mockRestore();
  }
});
