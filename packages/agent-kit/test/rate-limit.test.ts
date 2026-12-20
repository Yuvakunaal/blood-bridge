// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITED } from "../src/provider-messages.js";
import type { RuntimeEngine } from "../src/runtime-types.js";
import { installTurnGuard } from "../src/turn-guard.js";

/*
 * A provider's rate limit or quota (429) ends the turn at once: no reply, no countdown,
 * one plain note under the message.
 */

const NOTE =
  "Your AI provider's limit was reached, so this wasn't answered. Check usage in your provider's dashboard (for example Google AI Studio or OpenRouter), or switch key in AI model settings.";

beforeEach(() => {
  document.body.innerHTML = `<div id="ns-msgs"><div class="ns-msg user">what stock do we have?</div></div>`;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const notes = () => [...document.querySelectorAll(".bb-note-limit")].map((n) => n.textContent);

function limitedEngine() {
  const chat = vi.fn(async () => {
    throw { status: 429, message: "429 Resource exhausted. Quota 15 per minute, retry in 28s" };
  });
  const engine = {
    _makeCtx: () => ({ isTop: true, llm: { chat } }),
    runTurn: vi.fn(async (_message: string) => {
      const ctx = engine._makeCtx() as unknown as {
        llm: { chat: (i: unknown) => Promise<unknown> };
      };
      await ctx.llm.chat({ messages: [{ role: "user", content: "what stock?" }] });
      return { text: "unreachable" };
    }),
  };
  return { engine, chat };
}

describe("a rate limit or quota", () => {
  it("ends the turn at once with one plain note under the message, no counts or timers", async () => {
    const { engine, chat } = limitedEngine();
    const countdown = vi.fn();
    installTurnGuard(engine as unknown as RuntimeEngine, countdown);
    expect(await engine.runTurn("what stock do we have?")).toEqual({ text: "" });
    expect(chat).toHaveBeenCalledTimes(1); // not retried
    expect(countdown).not.toHaveBeenCalled(); // no countdown
    expect(notes()).toEqual([NOTE]);
    expect(RATE_LIMITED).toBe(NOTE);
    expect(NOTE).not.toMatch(/\d/);
    expect(document.querySelector("#ns-msgs")!.textContent).not.toMatch(
      /Retry cancelled|429|28s|15/,
    );
    const user = document.querySelector(".ns-msg.user")!;
    expect(user.nextElementSibling!.classList.contains("bb-note-limit")).toBe(true);
  });

  it("a partner step that reports the limit also ends as the note, not a reply", async () => {
    const engine = {
      _makeCtx: () => ({}),
      runTurn: vi.fn(async (_message: string) => ({
        text: `**Northgate couldn't be asked: ${RATE_LIMITED.split(". ")[0]}.**\n\nNothing was recorded.`,
      })),
    };
    installTurnGuard(engine as unknown as RuntimeEngine);
    expect(await engine.runTurn("Ask Northgate for compatible units")).toEqual({ text: "" });
    expect(notes()).toEqual([NOTE]);
  });

  it("staff questions code can answer still answer at once", async () => {
    const { engine, chat } = limitedEngine();
    installTurnGuard(engine as unknown as RuntimeEngine, undefined, undefined, {
      staffReply: async (m) =>
        /stock/.test(m) ? "Here is Northgate’s red cell stock." : undefined,
    });
    expect(await engine.runTurn("what stock do we have?")).toEqual({
      text: "Here is Northgate’s red cell stock.",
    });
    expect(chat).not.toHaveBeenCalled();
    expect(notes()).toEqual([]);
  });
});
