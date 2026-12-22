import { chatActivity } from "@bb/agent-kit";
import type { BankSite } from "@bb/schemas";
import { BANKS, originOf } from "../sites.js";
import { desk as sharedDesk, type DeskStore } from "./store.js";

/*
 * Keeps pending holds current while the desk is open, so a bank's approval shows without
 * asking the assistant. It reads the bank's own get_hold_status through the bank's own
 * action bridge, the same shared read the assistant uses: the bank's code runs on the
 * bank's origin, answers only this desk's origin and can change nothing. No model runs and
 * no message is sent. A new hold still needs the consent card and the bank's window.
 */

export const POLL_MS = 15_000;
/** After failures the wait doubles up to this, so an unreachable bank isn't hammered. */
export const MAX_POLL_MS = 60_000;
/** Focus and visibility events often arrive together: one check serves both. */
const MIN_GAP_MS = 2_000;

/** One bank's hold status, by reference. Throws when the bank can't be read. */
export interface StatusReader {
  read(bank: BankSite, reference: string): Promise<unknown>;
  close(): void;
}

interface BridgeClient {
  connect(popup?: boolean): Promise<void>;
  request(type: string, payload: Record<string, unknown>): Promise<unknown>;
  dispose(): void;
}

/** Reads through each bank's bridge, keeping its hidden frame open between checks. */
export function bridgeReader(): StatusReader {
  const clients = new Map<string, Promise<BridgeClient>>();
  const open = async (bank: BankSite) => {
    // The runtime's own copy, loaded by URL and never bundled (see boot-runtime.ts).
    const url = new URL("runtime/action-transport.js", new URL("./", location.href)).href;
    const { ActionBridgeClient } = (await import(/* @vite-ignore */ url)) as {
      ActionBridgeClient: new (url: string) => BridgeClient;
    };
    const client = new ActionBridgeClient(originOf(bank) + "/bridge/action-bridge.html");
    await client.connect();
    return client;
  };
  const drop = (id: string) => {
    void clients.get(id)?.then(
      (client) => client.dispose(),
      () => undefined,
    );
    clients.delete(id);
  };
  return {
    async read(bank, reference) {
      let client = clients.get(bank.id);
      if (!client) clients.set(bank.id, (client = open(bank)));
      try {
        return await (
          await client
        ).request("execute", {
          name: "get_hold_status",
          args: { reference },
          requestId: crypto.randomUUID(),
        });
      } catch (error) {
        drop(bank.id);
        throw error;
      }
    },
    close() {
      for (const id of [...clients.keys()]) drop(id);
    },
  };
}

export interface HoldWatchOptions {
  desk?: DeskStore;
  reader?: StatusReader;
  /** A turn is running: its own status check and consent card must not be disturbed. */
  busy?: () => boolean;
}

/** Start watching. Returns the function that stops it. */
export function watchHolds({
  desk = sharedDesk,
  reader = bridgeReader(),
  busy = () => chatActivity.getState().active,
}: HoldWatchOptions = {}): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let stopped = false;
  let failures = 0;
  let last = -Infinity;

  const pending = () => {
    const s = desk.store.getState();
    return s.status === "signed_off" ? s.holds.filter((h) => h.status === "pending") : [];
  };
  const visible = () => document.visibilityState === "visible";

  const schedule = () => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    if (!pending().length) {
      failures = 0;
      reader.close();
      return;
    }
    // A hidden tab waits for the visitor to come back.
    if (visible())
      timer = setTimeout(() => void check(), Math.min(POLL_MS * 2 ** failures, MAX_POLL_MS));
  };

  async function check() {
    if (checking || stopped) return;
    const holds = pending();
    if (!holds.length || !visible() || busy()) return schedule();
    checking = true;
    last = performance.now();
    const results = await Promise.all(
      holds.map(async (hold) => {
        const bank = BANKS.find((b) => b.id === hold.bankId);
        if (!bank) return true;
        try {
          const result = await reader.read(bank, hold.reference);
          // A turn that began meanwhile reads the status itself.
          if (!stopped && !busy()) desk.refreshHold(bank.id, result);
          return true;
        } catch {
          return false;
        }
      }),
    );
    checking = false;
    failures = results.every(Boolean) ? 0 : failures + 1;
    schedule();
  }

  const back = () => {
    if (visible() && performance.now() - last > MIN_GAP_MS) void check();
    else if (!timer && !checking) schedule();
  };
  const unsubscribe = desk.store.subscribe((s, before) => {
    if ((s.holds !== before.holds || s.status !== before.status) && !checking) {
      if (!timer || !pending().length) schedule();
    }
  });
  document.addEventListener("visibilitychange", back);
  window.addEventListener("focus", back);
  void check();

  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("focus", back);
    reader.close();
  };
}
