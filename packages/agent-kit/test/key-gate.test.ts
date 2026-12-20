import { describe, expect, it, vi } from "vitest";
import { LOCKED_MESSAGE, hasSavedKey, installKeyGate } from "../src/key-gate.js";
import type { RuntimeEngine } from "../src/runtime-types.js";

function fakeEngine(byokKey?: string) {
  const calls: string[] = [];
  const engine = {
    byokKey,
    onActionConfirm: vi.fn(),
    onConsent: vi.fn(),
    streamTurn: vi.fn(() => {
      calls.push("streamTurn");
      return { ok: true };
    }),
    runTurn: vi.fn(async () => {
      calls.push("runTurn");
      return "ran";
    }),
    submitActions: vi.fn(async () => {
      calls.push("submitActions");
      return [];
    }),
  } as unknown as RuntimeEngine;
  return { engine, calls };
}

describe("the key gate", () => {
  it.each([
    [undefined, false],
    ["", false],
    ["demo", false],
    ["gsk_abc", true],
  ])("a saved key of %j counts as %s", (key, saved) => {
    expect(hasSavedKey({ byokKey: key })).toBe(saved);
  });

  it("with no key, refuses every way to start a turn, and nothing reaches the engine", async () => {
    const { engine, calls } = fakeEngine();
    const gate = installKeyGate(engine);
    expect(gate.locked).toBe(true);
    expect(() => engine.streamTurn("hi")).toThrow(LOCKED_MESSAGE);
    await expect(engine.runTurn("hi")).rejects.toThrow(LOCKED_MESSAGE);
    await expect(engine.submitActions({})).rejects.toThrow(LOCKED_MESSAGE);
    expect(calls).toEqual([]);
  });

  it("with a saved key, every turn runs as before", async () => {
    const { engine, calls } = fakeEngine("gsk_abc");
    const gate = installKeyGate(engine);
    expect(gate.locked).toBe(false);
    expect(engine.streamTurn("hi")).toEqual({ ok: true });
    await expect(engine.runTurn("hi")).resolves.toBe("ran");
    expect(calls).toEqual(["streamTurn", "runTurn"]);
  });

  it("the guided demo unlocks it and tells subscribers", async () => {
    const { engine, calls } = fakeEngine();
    const gate = installKeyGate(engine);
    const listener = vi.fn();
    const unsubscribe = gate.subscribe(listener);
    gate.unlockForDemo();
    expect(gate.locked).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    await engine.runTurn("hi");
    expect(calls).toEqual(["runTurn"]);
    unsubscribe();
  });
});

it("bounds chat history before the next model turn", async () => {
  const { engine } = fakeEngine("demo");
  const history = Array.from({ length: 12 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: String(i),
  }));
  const target = Object.assign(engine, { history });
  const gate = installKeyGate(target);
  gate.unlockForDemo();
  await target.runTurn();
  expect(target.history).toEqual(history.slice(-4));
});

it("preserves all Northgate exchanges through the key gate", async () => {
  const { engine } = fakeEngine("demo");
  const history = Array.from({ length: 32 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: String(i),
  }));
  const target = Object.assign(engine, { history });
  installKeyGate(target, true).unlockForDemo();
  await target.runTurn();
  expect(target.history).toHaveLength(32);
});
