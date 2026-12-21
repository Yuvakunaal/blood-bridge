import type { ModelInput } from "./continuation.js";
import type { Receipt } from "./outcomes.js";
import { runtimeStop, RATE_LIMITED } from "./provider-messages.js";

export interface BankPeer {
  url: string;
  tool: string;
  diagnose: (stage: string) => void;
  read: (
    receipt: Receipt,
  ) => { facts: string; demoNote?: string; reply: (text: string) => string } | undefined;
  settle: (result: { error: string } | { reply: string }) => void;
}
export interface SearchOptions {
  peers: BankPeer[];
  current: () => boolean;
  summary: () => string;
  limited: () => void;
}
export type BeginSearch = (reference: string, signedAt: string) => SearchOptions | undefined;

const answer = (content: string) => ({ content, toolCalls: [] });
const call = (name: string, args: object) => ({
  content: "",
  toolCalls: [
    {
      id: crypto.randomUUID(),
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    },
  ],
});

const FETCH_MS = 8000;
const CALL_MS = 20000;
const READ_MS = 8000;

function transportFailure(message: string) {
  return /^(?:Failed to fetch|Load failed|NetworkError|Action bridge (?:closed|unavailable)|(?:manifest|network|links) fetch (?:408|5\d\d) for )/i.test(
    message,
  );
}

function timedOut(message: string) {
  return /timed out|timeout/i.test(message);
}

// Every peer has its own stock receipt, deadline and reply. Only the runtime
// dispatches the network and action calls, including consent and budget checks.
export class BankSearch {
  private pending = new Set<BankPeer>();
  private retried = new Set<BankPeer>();
  private responses = new Map<BankPeer, string>();
  private controllers = new Map<BankPeer, AbortController>();
  rateLimited = false;
  constructor(
    readonly options: SearchOptions,
    readonly enquiry: string,
  ) {
    for (const peer of options.peers) this.pending.add(peer);
  }
  active(peer: BankPeer) {
    return this.pending.has(peer) && this.options.current() && !this.rateLimited;
  }
  fail(peer: BankPeer, reason: string) {
    if (!this.pending.delete(peer)) return;
    this.controllers.get(peer)?.abort();
    if (!this.options.current()) return;
    // The verified receipt is sufficient even when narration or the return trip fails.
    const reply = this.responses.get(peer);
    if (reply) {
      peer.settle({ reply });
      peer.diagnose(reason + " Verified stock retained.");
    } else if (!this.rateLimited) peer.settle({ error: reason });
  }
  stop() {
    for (const peer of this.pending) this.fail(peer, "The request stopped.");
  }
  limit() {
    this.rateLimited = true;
    this.stop();
    if (this.options.current()) this.options.limited();
  }
  finish(messages: NonNullable<ModelInput["messages"]>) {
    for (const peer of this.pending) {
      const raw = messages.findLast((m) => m.name === peer.tool)?.content ?? "";
      this.fail(
        peer,
        runtimeStop(raw) ??
          (raw.startsWith("The user declined to contact ")
            ? raw
            : "Bridge call failed. No verified stock reply."),
      );
    }
    return answer(
      this.rateLimited
        ? RATE_LIMITED
        : this.options.current()
          ? this.options.summary()
          : "The signed request changed. Ask banks again.",
    );
  }
  private retry(peer: BankPeer, stage: string, message: string) {
    if (
      !this.active(peer) ||
      this.retried.has(peer) ||
      runtimeStop(message) ||
      !(transportFailure(message) || timedOut(message))
    )
      return false;
    this.retried.add(peer);
    peer.diagnose(stage + (timedOut(message) ? " timed out." : " failed.") + " Retrying once.");
    return true;
  }

  // Only a single, registered, read-only get_stock can receive a fresh invocation ID.
  // Never replay a session: that could repeat a provider turn or a different action.
  async stockRead(
    peer: BankPeer,
    args: unknown[],
    execute: (...args: unknown[]) => Promise<Receipt[]>,
    cancel: AbortSignal,
  ) {
    const plan = args[0];
    if (!Array.isArray(plan) || plan.length !== 1) return execute(...args);
    const entry = plan[0]?.entry;
    if (entry?.effect !== "read" || entry.ref !== peer.url + "#get_stock") return execute(...args);
    // The registry aborts the bridge on its own timer. Bound both attempts inside CALL_MS.
    const bounded = [
      { ...plan[0], entry: { ...entry, timeoutMs: Math.min(entry.timeoutMs ?? READ_MS, READ_MS) } },
    ];
    const read = (id: unknown) => {
      cancel.throwIfAborted();
      if (!this.active(peer)) throw Error("Stock check stopped.");
      return execute(bounded, args[1], id);
    };
    const receipts = await read(args[2]);
    const first = receipts?.[0];
    if (
      !cancel.aborted &&
      receipts?.length === 1 &&
      first?.action === entry.ref &&
      first?.status === "unknown" &&
      this.retry(peer, "Bridge call", first.error ?? "")
    ) {
      return read(crypto.randomUUID());
    }
    return receipts;
  }

  async remote(
    url: string,
    load: () => Promise<{ invoke: (...args: unknown[]) => Promise<unknown> }>,
    cancel: AbortSignal,
  ) {
    const peer = this.options.peers.find((p) => p.url === url);
    if (!peer || !this.active(peer)) throw Error("Unexpected bank or changed request.");
    const controller = new AbortController();
    this.controllers.set(peer, controller);
    const run = async <T>(
      stage: "Fetch" | "Bridge call",
      task: () => Promise<T>,
      ms: number,
    ): Promise<T> => {
      cancel.throwIfAborted();
      if (!this.active(peer)) throw Error("The signed request changed.");
      const signal = AbortSignal.any([controller.signal, cancel]);
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abort = () => {};
      try {
        return await Promise.race([
          new Promise<never>((_, reject) => {
            abort = () => reject(Error("Stock check stopped."));
            timer = setTimeout(() => reject(Error("The request timed out.")), ms);
            signal.addEventListener("abort", abort, { once: true });
          }),
          task(),
        ]);
      } catch (e) {
        const message = e instanceof Error ? e.message : "";
        if (stage === "Fetch" && !signal.aborted && this.retry(peer, stage, message)) {
          return run(stage, task, FETCH_MS / 2);
        }
        const safe =
          runtimeStop(message) ??
          (/^(?:manifest|network|links) fetch \d{3} for https?:\/\/[a-z0-9.:_/-]+$/i.test(message)
            ? message
            : undefined);
        this.fail(
          peer,
          signal.aborted
            ? "Stock check stopped."
            : timedOut(message)
              ? stage + " timed out."
              : stage + " failed." + (safe ? " " + safe : ""),
        );
        throw e;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
      }
    };
    const session = await run("Fetch", load, FETCH_MS);
    return {
      invoke: async (...args: unknown[]) => {
        const result = await run("Bridge call", () => session.invoke(...args), CALL_MS);
        const reply = this.responses.get(peer);
        if (reply && this.active(peer)) {
          this.pending.delete(peer);
          peer.settle({ reply });
        } else {
          const text = (result as { result?: { text?: string } })?.result?.text ?? "";
          this.fail(peer, runtimeStop(text) ?? "Bridge call failed. No verified stock reply.");
        }
        return result;
      },
    };
  }

  // The stock checker hands typed facts to bank_desk. The provider sees
  // plain context only, with no generated tool calls or tool definitions.
  agent(
    peer: BankPeer,
    client: { chat: (input: ModelInput) => Promise<unknown> },
    cancel: AbortSignal,
    count: () => void,
  ) {
    let verified: ReturnType<BankPeer["read"]>;
    let attempted = false;
    return {
      observe: (receipts: Receipt[]) => {
        if (!this.active(peer) || receipts?.length !== 1) return;
        const receipt = receipts[0]!;
        verified = peer.read(receipt);
        if (verified) this.responses.set(peer, verified.reply(""));
        else if (receipt.status === "unknown") {
          this.fail(
            peer,
            timedOut(receipt.error ?? "") ? "Bridge call timed out." : "Bridge call failed.",
          );
        }
      },
      chat: async (input: ModelInput) => {
        if (!this.active(peer)) return answer("The request stopped.");
        const has = (name: string) => input.tools?.some((t) => t.function.name === name);
        const last = input.messages?.at(-1);
        if (last?.role !== "tool") {
          if (has("stock_checker")) return call("stock_checker", { request: this.enquiry });
          if (has("website_get_stock")) return call("website_get_stock", {});
        }
        if (!verified) {
          this.fail(
            peer,
            runtimeStop(last?.content ?? "") ??
              "Bridge call failed. The bank did not return valid stock.",
          );
          return answer("No verified stock.");
        }
        if (last?.name === "website_get_stock") return answer(verified.facts);
        if (last?.name !== "stock_checker" || attempted) return answer("No verified stock.");
        attempted = true;
        const { tools: _tools, ...rest } = input;
        const signal = AbortSignal.any([
          cancel,
          this.controllers.get(peer)!.signal,
          ...(input.signal ? [input.signal] : []),
        ]);
        signal.throwIfAborted();
        count();
        const response = (await client.chat({
          ...rest,
          signal,
          messages: [
            ...(input.messages ?? []).filter((m) => m.role === "system"),
            { role: "user", content: this.enquiry },
            { role: "user", content: verified.facts },
          ],
        })) as { content?: string };
        if (!this.active(peer)) return answer("The request stopped.");
        // Attach the simulated stock note to the bank agent's reply, never its prompt.
        const raw = response.content ?? "";
        const text = verified.reply(verified.demoNote ? raw + "\n" + verified.demoNote : raw);
        this.responses.set(peer, text);
        return answer(text);
      },
    };
  }
}
