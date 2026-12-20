import type { RuntimeEngine } from "./runtime-types.js";

/*
 * The key gate. The manifest's default router is the scripted demo (mock: true), so the
 * runtime itself would happily send a keyless message there. Until the visitor saves a
 * key or starts the guided demo, nothing may reach /demo-llm/v1: the page hides the
 * chat input and shows a notice instead, and every way to start a turn refuses here.
 *
 * Saving a key reloads the page (runtime/ui.js, Save and start), so whether a key is
 * saved is known at boot and never changes while the page is open.
 */

export const LOCKED_MESSAGE = "Add your key in AI model settings, or start the guided demo.";

export interface KeyGate {
  /** True while the chat may not run: no key saved, and the guided demo not started. */
  readonly locked: boolean;
  /** Start the guided demo, which unlocks the chat on the scripted router. */
  unlockForDemo(): void;
  subscribe(listener: () => void): () => void;
}

export function hasSavedKey(engine: Pick<RuntimeEngine, "byokKey">): boolean {
  return !!engine.byokKey && engine.byokKey !== "demo";
}

/** Wrap the engine's turn entry points so a locked gate refuses every turn. */
export function installKeyGate(engine: RuntimeEngine, keepStaffHistory = false): KeyGate {
  let locked = !hasSavedKey(engine);
  const listeners = new Set<() => void>();
  const refuse = () => new Error(LOCKED_MESSAGE);

  for (const method of ["streamTurn", "runTurn", "submitActions"] as const) {
    const original = engine[method].bind(engine) as (...args: unknown[]) => unknown;
    (engine as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
      if (locked) {
        if (method === "streamTurn") throw refuse();
        return Promise.reject(refuse());
      }
      // Keep two recent exchanges. Actions re-read live state each turn.
      if (
        !keepStaffHistory &&
        method === "runTurn" &&
        engine.history &&
        engine.history.length > 4
      ) {
        engine.history = engine.history.slice(-4);
      }
      return original(...args);
    };
  }

  return {
    get locked() {
      return locked;
    },
    unlockForDemo() {
      locked = false;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
