// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TurnPlan } from "../src/continuation.js";
import { RATE_LIMITED, runtimeStop } from "../src/provider-messages.js";
import type { RuntimeEngine } from "../src/runtime-types.js";
import { failureMessage, installTurnGuard } from "../src/turn-guard.js";

/*
 * A provider's rate limit or quota (429) ends the turn at once: no reply, no countdown,
 * one plain note under the message. The spec's visible errors (denied origin, invalid
 * network, cycle, over budget, loop) are shown as the runtime words them.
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

  it("staff reads use the board only after the model is rate limited", async () => {
    const { engine, chat } = limitedEngine();
    installTurnGuard(engine as unknown as RuntimeEngine, undefined, undefined, {
      staffReply: async (m) =>
        /stock/.test(m) ? "Here is Northgate’s red cell stock." : undefined,
    });
    expect(await engine.runTurn("what stock do we have?")).toEqual({
      text: "Here is Northgate’s red cell stock.\n\nModel unavailable. Answered from the board.",
    });
    expect(chat).toHaveBeenCalledTimes(1);
    expect(notes()).toEqual([]);
  });
});

/* The spec's visible errors, as the runtime words them (runtime/engine.js, runner.js, remote.js). */
const STOPS = [
  "Policy: evil.example is not in blood_bridge's allowed_peers; refusing to contact it.",
  "Network 'northgate_blood_centre' (localhost:8081) failed validation: front_man is missing",
  "No published network named 'other' at localhost:8081; refusing to run a different network.",
  "composition cycle detected: blood_bridge -> northgate_blood_centre -> blood_bridge",
  "composition depth limit (5) exceeded",
  "Skipped Northgate Blood Centre: this message already used its 4 partner calls.",
  "Agent bridge_desk used all 12 of its steps on tool calls and gave no answer.",
];

describe("the spec's visible errors stay visible", () => {
  it.each(STOPS)("%s", (stop) => {
    expect(runtimeStop(`Error from tool 'northgate_blood_centre': ${stop}`)).toBe(stop);
    expect(failureMessage(new Error(stop))).toBe(stop);
  });

  it("a thrown runtime stop ends the turn with its own words in the reply", async () => {
    for (const stop of STOPS) {
      const engine = {
        _makeCtx: () => ({}),
        runTurn: vi.fn(async () => {
          throw new Error(stop);
        }),
      };
      installTurnGuard(engine as unknown as RuntimeEngine);
      const result = (await engine.runTurn()) as { text: string };
      expect(result.text, stop).toContain(stop);
    }
  });

  it("Northgate's step shows a skip, a denied origin or a cycle instead of a guess", () => {
    const plan = new TurnPlan("Ask Northgate for compatible units");
    const signed = {
      role: "tool",
      name: "website_get_desk_state",
      content: JSON.stringify({
        status: "succeeded",
        result: {
          status: "signed_off",
          signedOffAt: "2026-12-18T12:00:00Z",
          request: { recipient: "O-" },
        },
      }),
    };
    plan.next(
      {
        messages: [{ role: "user", content: "x" }, signed],
        tools: [
          { function: { name: "website_compatible_groups" } },
          { function: { name: "northgate_blood_centre" } },
        ],
      },
      false,
    );
    const skipped = plan.next(
      {
        messages: [
          { role: "user", content: "x" },
          {
            role: "tool",
            name: "northgate_blood_centre",
            content:
              "Skipped Northgate Blood Centre: this message already used its 4 partner calls. Continue with available results and do not retry it.",
          },
        ],
      },
      false,
    ) as { content: string };
    expect(skipped.content).toBe(
      "Northgate couldn't be asked: Skipped Northgate Blood Centre: this message already used its 4 partner calls. Nothing was recorded, and the request stays signed off.",
    );
  });
});

it("uses selected Hinglish for both provider-limit paths even on English input", async () => {
  const { selectHinglish } = await import("../src/chat.js");
  selectHinglish(true);
  try {
    const desk = limitedEngine();
    installTurnGuard(desk.engine as unknown as RuntimeEngine);
    await desk.engine.runTurn("draft a request");
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toContain("limit aa gayi hai");
    const bank = limitedEngine();
    installTurnGuard(bank.engine as unknown as RuntimeEngine, undefined, undefined, {
      staffReply: async (_, mixed) => (mixed ? "Koi hold pending nahi hai." : "No holds waiting."),
    });
    expect(await bank.engine.runTurn("pending holds")).toEqual({
      text: "Koi hold pending nahi hai.\n\nModel available nahi hai. Jawab board se hai.",
    });
  } finally {
    selectHinglish(false);
  }
});
