import type { ModelInput } from "./continuation.js";
import type { Receipt } from "./outcomes.js";
import { runtimeStop, RATE_LIMITED } from "./provider-messages.js";

export interface BankPeer {
  url: string;
  tool: string;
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

// Every peer has its own stock receipt, deadline and reply. Only the runtime
// dispatches the network and action calls, including consent and budget checks.
export class BankSearch {
  private pending = new Set<BankPeer>();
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
    if (this.options.current() && !this.rateLimited) peer.settle({ error: reason });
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
          (raw.startsWith("The user declined to contact ") ? raw : "No verified stock reply."),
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
  async remote(
    url: string,
    load: () => Promise<{ invoke: (...args: unknown[]) => Promise<unknown> }>,
  ) {
    const peer = this.options.peers.find((p) => p.url === url);
    if (!peer || !this.active(peer)) throw Error("Unexpected bank or changed request.");
    const controller = new AbortController();
    this.controllers.set(peer, controller);
    const run = async <T>(task: () => Promise<T>, ms: number): Promise<T> => {
      if (!this.active(peer)) throw Error("The signed request changed.");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const signal = controller.signal;
      const abort = () => controller.abort();
      try {
        return await Promise.race([
          new Promise<never>((_, reject) => {
            timer = setTimeout(abort, ms);
            signal.addEventListener("abort", () => reject(Error("The request timed out.")), {
              once: true,
            });
          }),
          task(),
        ]);
      } catch (e) {
        const message = e instanceof Error ? e.message : "No response.";
        this.fail(
          peer,
          runtimeStop(message) ??
            (/^(?:Failed to fetch|The request timed out\.|(?:manifest|network|links) fetch \d{3} for https?:\/\/[a-z0-9.:_/-]+)$/i.test(
              message,
            )
              ? message
              : "The bank could not be reached."),
        );
        throw e;
      } finally {
        clearTimeout(timer);
      }
    };
    const session = await run(load, 8000);
    return {
      invoke: async (...args: unknown[]) => {
        const result = await run(() => session.invoke(...args), 20000);
        const reply = this.responses.get(peer);
        if (reply && this.active(peer)) {
          this.pending.delete(peer);
          peer.settle({ reply });
        } else {
          const text = (result as { result?: { text?: string } })?.result?.text ?? "";
          this.fail(peer, runtimeStop(text) ?? "No verified stock reply.");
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
        if (this.active(peer) && receipts.length === 1) verified = peer.read(receipts[0]!);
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
            runtimeStop(last?.content ?? "") ?? "The bank did not return valid stock.",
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
