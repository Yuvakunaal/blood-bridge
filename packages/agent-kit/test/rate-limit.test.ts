// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_ANSWERED, notAnsweredNote, waitingText } from "../src/provider-messages.js";
import { CANCELLED, providerLabel, setRateLimitedBy } from "../src/provider.js";
import type { RuntimeEngine } from "../src/runtime-types.js";
import { chatActivity } from "../src/chat.js";
import { installTurnControls } from "../src/chat-input.js";
import { installTurnGuard } from "../src/turn-guard.js";

/*
 * When the AI provider's limit stops a turn, the chat says so under the message, names
 * the provider and model, and suggests switching key. "Retry cancelled." is never posted
 * as a reply, and questions code can answer still answer at once.
 */

type Input = { messages: { role: string; content: string }[]; signal?: AbortSignal };
const LIMITED = { status: 429, message: "429 Too Many Requests" };

beforeEach(() => {
  document.body.innerHTML = `
    <div id="ns-msgs"><div class="ns-msg user">what stock do we have?</div></div>
    <div class="ns-inputbar" data-turn-active="false">
      <input id="ns-input" /><button id="ns-send">Send</button>
    </div>`;
  setRateLimitedBy({ provider: "Google AI Studio", model: "gemini-3.5-flash-lite" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  setRateLimitedBy(undefined);
  vi.restoreAllMocks();
});

const notes = () => [...document.querySelectorAll(".bb-note-limit")].map((n) => n.textContent);
const chatText = () => document.querySelector("#ns-msgs")!.textContent ?? "";

function engineWith(
  turn: (ctx: { llm: { chat: (i: Input) => Promise<unknown> } }) => Promise<unknown>,
) {
  const chat = vi.fn(async () => {
    throw LIMITED;
  });
  const engine = {
    _makeCtx: () => ({ isTop: true, llm: { chat } }),
    runTurn: vi.fn(async (_message: string) => turn(engine._makeCtx() as never)),
  };
  return { engine, chat };
}

describe("a turn the provider's limit stops", () => {
  it("Cancel on the countdown leaves a note under the message, not a reply", async () => {
    const { engine } = engineWith(async (ctx) => {
      await ctx.llm.chat({ messages: [{ role: "user", content: "what stock?" }] });
      return { text: "unreachable" };
    });
    // The visitor presses Cancel as soon as the countdown shows.
    installTurnGuard(engine as unknown as RuntimeEngine, (seconds, cancel) => {
      if (seconds > 0) setTimeout(cancel, 0);
    });
    const result = await engine.runTurn("what stock do we have?");
    expect(result).toEqual({ text: "" }); // the runtime shows no reply bubble
    expect(chatText()).not.toContain(CANCELLED);
    expect(notes()).toEqual([
      notAnsweredNote({ provider: "Google AI Studio", model: "gemini-3.5-flash-lite" }),
    ]);
    const note = notes()[0]!;
    expect(note).toContain(NOT_ANSWERED);
    expect(note).toContain("Google AI Studio (gemini-3.5-flash-lite) hit its limit.");
    expect(note).toContain("switch to another key in AI model settings");
    // Directly under the message it belongs to.
    expect(
      document
        .querySelector(".ns-msg.user")!
        .nextElementSibling!.classList.contains("bb-note-limit"),
    ).toBe(true);
  });

  it("a message sent while waiting ends the turn and is sent again as its own turn", async () => {
    const steer = new AbortController();
    const { engine, chat } = engineWith(async (ctx) => {
      // The runtime aborts the waiting call on the new message, then runs it again.
      await ctx.llm
        .chat({ messages: [{ role: "user", content: "what stock?" }], signal: steer.signal })
        .catch(() => {});
      await ctx.llm.chat({ messages: [{ role: "user", content: "what stock? pending holds?" }] });
      return { text: "unreachable" };
    });
    installTurnGuard(engine as unknown as RuntimeEngine, (seconds) => {
      if (seconds > 0 && !steer.signal.aborted) {
        // The runtime shows the typed message in the chat, then aborts the call.
        const typed = document.createElement("div");
        typed.className = "ns-msg user ns-steering-message";
        typed.textContent = "pending holds dikhao";
        document.querySelector("#ns-msgs")!.append(typed);
        setTimeout(() => steer.abort(new DOMException("superseded", "AbortError")), 0);
      }
    });
    const sent: string[] = [];
    document.querySelector("#ns-send")!.addEventListener("click", () => {
      sent.push((document.querySelector("#ns-input") as HTMLInputElement).value);
    });
    expect(await engine.runTurn("what stock do we have?")).toEqual({ text: "" });
    expect(chat).toHaveBeenCalledTimes(1); // the re-run never called the provider again
    expect(notes()).toHaveLength(1);
    expect(document.querySelector(".ns-steering-message")).toBeNull();
    await vi.waitFor(() => expect(sent).toEqual(["pending holds dikhao"]));
  });
});

describe("sending a new message during the countdown", () => {
  it("is allowed only while waiting out the limit, and replaces the waiting message", async () => {
    document.body.innerHTML = `<div id="mount">
      <div id="ns-msgs"><div class="ns-msg user">which donor drive should we plan?</div></div>
      <div class="ns-inputbar" data-turn-active="false">
        <input id="ns-input" /><button id="ns-send">Send</button>
      </div></div>`;
    const mount = document.querySelector<HTMLElement>("#mount")!;
    const send = mount.querySelector<HTMLButtonElement>("#ns-send")!;
    const input = mount.querySelector<HTMLInputElement>("#ns-input")!;
    const stop = installTurnControls(mount)!;
    const sent: string[] = [];
    send.addEventListener("click", () => sent.push(input.value));
    let sendWasDisabled: boolean | undefined;
    const { engine } = engineWith(async (ctx) => {
      await ctx.llm.chat({ messages: [{ role: "user", content: "donor drive?" }] });
      return { text: "unreachable" };
    });
    installTurnGuard(engine as unknown as RuntimeEngine, (seconds) => {
      if (seconds > 0 && sendWasDisabled === undefined) {
        // The countdown shows: Send is on, and the staff member asks something else.
        sendWasDisabled = send.disabled;
        input.value = "pending holds dikhao";
        send.click();
      }
    });
    chatActivity.setState({ active: true });
    expect(send.disabled).toBe(true); // an ordinary running turn: one message, one reply
    const result = await engine.runTurn("which donor drive should we plan?");
    expect(sendWasDisabled).toBe(false);
    expect(result).toEqual({ text: "" });
    expect(notes()).toHaveLength(1);
    await vi.waitFor(() => expect(sent).toEqual(["pending holds dikhao"]));
    stop();
  });
});

describe("questions code can answer", () => {
  it("answer at once on the staff page while the model is rate limited", async () => {
    const { engine, chat } = engineWith(async () => ({ text: "from the model" }));
    const run = engine.runTurn;
    installTurnGuard(engine as unknown as RuntimeEngine, undefined, undefined, {
      staffReply: async (m) =>
        /stock|holds/i.test(m) ? "Here is Northgate’s red cell stock." : undefined,
    });
    const started = performance.now();
    expect(await engine.runTurn("what stock do we have?")).toEqual({
      text: "Here is Northgate’s red cell stock.",
    });
    expect(performance.now() - started).toBeLessThan(200);
    expect(chat).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled(); // no model turn at all
  });
});

describe("the countdown names who hit the limit", () => {
  it("shows the provider and model", () => {
    expect(waitingText(12, 429, { provider: "Groq", model: "openai/gpt-oss-20b" })).toBe(
      "Groq (openai/gpt-oss-20b) rate limit reached (429). Trying again in 12 s",
    );
    expect(waitingText(12, 429)).toBe("AI provider rate limit reached (429). Trying again in 12 s");
  });
  it.each([
    ["generativelanguage.googleapis.com", "Google AI Studio"],
    ["api.groq.com", "Groq"],
    ["openrouter.ai", "OpenRouter"],
    ["llm.example.org", "llm.example.org"],
  ])("%s is %s", (host, label) => expect(providerLabel(host)).toBe(label));
});
