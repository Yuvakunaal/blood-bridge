// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { installTurnGuard } from "../src/turn-guard.js";
import type { RuntimeEngine } from "../src/runtime-types.js";

it("retains displayed exchanges past twelve turns, drops unsafe replies and respects clearing", async () => {
  const seen: string[][] = [];
  const fallback = vi.fn();
  const engine: Pick<RuntimeEngine, "runTurn" | "history"> = {
    history: [],
    async runTurn(input) {
      seen.push(this.history!.map((m) => m.content));
      const text = input === "uska expiry kab hai?" ? "website_stock_summary" : "Check the board.";
      this.history = [...this.history!, { role: "assistant", content: text }].slice(-24);
      return { text };
    },
  };
  installTurnGuard(engine as RuntimeEngine, undefined, undefined, { staffReply: fallback });
  for (const question of [
    "Which group expires first?",
    ...Array<string>(13).fill("and A+?"),
    "uska expiry kab hai?",
    "and yesterday?",
  ])
    await engine.runTurn(question);
  expect(seen.at(-1)).toHaveLength(30);
  expect(seen.at(-1)?.[0]).toBe("Which group expires first?");
  expect(seen.at(-1)?.at(-1)).toContain("internal settings");
  expect(seen.at(-1)).not.toContain("website_stock_summary");
  engine.history = [];
  await engine.runTurn("hi");
  expect(seen.at(-1)).toEqual([]);
  expect(fallback).not.toHaveBeenCalled();
});
