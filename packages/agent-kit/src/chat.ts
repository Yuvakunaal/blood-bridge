import { forgetStock } from "./continuation.js";
import { createStore } from "zustand/vanilla";
import type { RuntimeEngine } from "./runtime-types.js";

/*
 * Page code around the runtime's chat: the turn state our components follow, and the
 * exchanges code answers itself (a clicked choice), added to the transcript and to the
 * history the model reads next turn. The runtime is not edited.
 */

/**
 * active: a turn runs, so choices and chips hide and nothing is sent twice.
 * demo: the guided demo runs on its script, which makes no AI calls.
 */
export const chatActivity = createStore<{
  redacted?: boolean;
  diagnostic?: string;
  active: boolean;
  demo: boolean;
  /**
   * The rest of a multi-step message ("…, sign it off and ask Northgate") that a question
   * stopped: sent once the draft is saved, unless the coordinator moves on.
   */
  followUp: string | null;
  /** The running turn only waits out the AI provider's limit: a new message may be sent. */
  limitWait?: boolean;
  /** A message sent during that wait, to send as its own turn once the turn has ended. */
  afterLimit?: string | null;
}>()(() => ({
  active: false,
  demo: false,
  followUp: null,
}));

type HistoryEngine = RuntimeEngine & { history?: { role: string; content: string }[] };
let engineRef: HistoryEngine | undefined;

/** Called once at boot, so code-answered exchanges reach the model's history. */
export function attachChat(engine: RuntimeEngine) {
  engineRef = engine as HistoryEngine;
}

let generation = 0;
export function resetChatContext() {
  generation++;
  if (engineRef?.history) engineRef.history = [];
  chatActivity.setState({ followUp: null, redacted: false });
  forgetStock();
}

function bubble(role: "user" | "bot", text: string) {
  const el = document.createElement("div");
  el.className = `ns-msg ${role}`;
  el.textContent = text;
  return el;
}

/**
 * Show an exchange code answered with no model call, such as a clicked choice, and keep
 * it in the conversation the model reads, as the runtime does after its own turns.
 */
export function postExchange(user: string, reply: string) {
  const msgs = document.querySelector<HTMLElement>("#ns-msgs");
  if (msgs) {
    msgs.append(bubble("user", user), bubble("bot", reply));
    msgs.scrollTop = msgs.scrollHeight;
  }
  const history = engineRef?.history;
  if (history) {
    history.push({ role: "user", content: user }, { role: "assistant", content: reply });
    if (history.length > 24) history.splice(0, history.length - 24);
  }
}

/**
 * A line code writes into the transcript mid-turn, such as the read-back before a
 * sign-off dialog. It is not added to the model's history: the turn's own reply is.
 */
export function postNote(text: string) {
  if (typeof document === "undefined") return;
  const msgs = document.querySelector<HTMLElement>("#ns-msgs");
  if (!msgs) return;
  const el = bubble("bot", text);
  el.classList.add("bb-note");
  msgs.append(el);
  msgs.scrollTop = msgs.scrollHeight;
}

/** Send text as if the coordinator typed it: chips are ordinary messages. */
export function sendAsVisitor(text: string) {
  const input = document.querySelector<HTMLInputElement>("#ns-input");
  const send = document.querySelector<HTMLButtonElement>("#ns-send");
  if (!input || !send || chatActivity.getState().active) return false;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  send.click();
  return true;
}

/** Send text as the coordinator once the runtime has finished its turn. */
export function sendWhenIdle(text: string, tries = 50, epoch = generation) {
  if (epoch !== generation) return;
  const bar = document.querySelector<HTMLElement>(".ns-inputbar");
  if (bar?.dataset.turnActive === "true" || chatActivity.getState().active) {
    if (tries > 0) setTimeout(() => sendWhenIdle(text, tries - 1, epoch), 100);
    return;
  }
  sendAsVisitor(text);
}

/** A saved draft goes on to the steps its message asked for, such as sign-off. */
export function continuePlan() {
  const { followUp } = chatActivity.getState();
  if (!followUp) return false;
  chatActivity.setState({ followUp: null });
  const epoch = generation;
  setTimeout(() => sendWhenIdle(followUp, 50, epoch), 0);
  return true;
}

/**
 * A note under the message this turn answers, not at the end of the chat: used when the
 * turn ends without a reply, such as when the AI provider's limit was reached.
 */
export function postNoteUnderMessage(text: string) {
  if (typeof document === "undefined") return;
  const msgs = document.querySelector<HTMLElement>("#ns-msgs");
  if (!msgs) return;
  const users = msgs.querySelectorAll<HTMLElement>(".ns-msg.user:not(.ns-steering-message)");
  const anchor = users.item(users.length - 1);
  const el = bubble("bot", text);
  el.classList.add("bb-note", "bb-note-limit");
  el.setAttribute("role", "status");
  if (anchor) anchor.after(el);
  else msgs.append(el);
  msgs.scrollTop = msgs.scrollHeight;
}

/**
 * Messages typed while a turn was waiting, which the runtime added to that turn. Removed
 * from the chat and returned, to send again as turns of their own.
 */
export function takeWaitingMessages(): string[] {
  if (typeof document === "undefined") return [];
  const typed = [
    ...document.querySelectorAll<HTMLElement>("#ns-msgs .ns-msg.user.ns-steering-message"),
  ];
  for (const el of typed) el.remove();
  return typed.map((el) => el.textContent?.trim() ?? "").filter(Boolean);
}
