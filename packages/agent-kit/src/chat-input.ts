import { chatActivity } from "./chat.js";
import { cancelTurn } from "./turn-guard.js";

/*
 * The chat's feel, built in page code around the runtime's input bar and message list
 * (the runtime is not edited):
 * - a textarea in place of the runtime's one-line input: Enter sends, Shift+Enter adds
 *   a line, and focus stays in it after sending;
 * - Send is disabled while a turn runs, and a Cancel button stops the turn;
 * - the transcript follows new messages unless the coordinator scrolled up, and then a
 *   "New message" button appears instead;
 * - the transcript is a polite live region, busy while a turn runs.
 */

const IDLE_PLACEHOLDER = "Type a request…";
const BUSY_PLACEHOLDER = "Wait for the reply, or press Cancel.";

/**
 * Put a textarea where the runtime's input was. The runtime keeps its own reference to
 * the old input, so that element's value, disabled, placeholder and focus are forwarded
 * to the textarea: everything the runtime reads or writes lands in the field on screen.
 * The textarea takes the id ns-input, so the page's tools and checks find it as before.
 */
export function upgradeInput(mount: HTMLElement): HTMLTextAreaElement | null {
  const old = mount.querySelector<HTMLInputElement>("input#ns-input");
  const send = mount.querySelector<HTMLButtonElement>("#ns-send");
  if (!old || !send) return mount.querySelector<HTMLTextAreaElement>("textarea#ns-input");

  const area = document.createElement("textarea");
  area.id = "ns-input";
  area.className = old.className;
  area.rows = 1;
  area.placeholder = old.placeholder || IDLE_PLACEHOLDER;
  area.setAttribute("aria-label", "Message to the assistant");
  area.setAttribute("aria-describedby", "bb-input-hint");
  area.value = old.value;
  area.disabled = old.disabled;
  old.replaceWith(area);

  const hint = document.createElement("span");
  hint.id = "bb-input-hint";
  hint.className = "sr-only";
  hint.textContent = "Enter sends. Shift and Enter adds a new line.";
  area.after(hint);

  Object.defineProperties(old, {
    value: {
      get: () => area.value,
      set: (v: string) => {
        area.value = v;
        grow(area);
      },
    },
    disabled: { get: () => area.disabled, set: (v: boolean) => (area.disabled = v) },
    // While a turn runs the runtime offers "guidance" for it; this page sends nothing
    // mid-turn, so the field says how to stop instead.
    placeholder: {
      get: () => area.placeholder,
      set: (v: string) => (area.placeholder = /guidance/i.test(v) ? BUSY_PLACEHOLDER : v),
    },
    focus: { value: (options?: FocusOptions) => area.focus(options) },
  });

  area.addEventListener("input", () => grow(area));
  area.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229)
      return;
    event.preventDefault();
    if (!send.disabled) send.click();
  });
  // Sending keeps focus in the field, ready for the next message.
  send.addEventListener("click", () => queueMicrotask(() => area.focus({ preventScroll: true })));
  return area;
}

/** Grow with the text, up to about six lines, then scroll. */
function grow(area: HTMLTextAreaElement) {
  area.style.height = "auto";
  area.style.height = `${Math.min(area.scrollHeight, 6 * 20 + 18)}px`;
}

/**
 * Send off and Cancel on while a turn runs. The runtime's own steering (sending more
 * text into a running turn) is not used: one message, one reply.
 */
export function installTurnControls(mount: HTMLElement) {
  const bar = mount.querySelector<HTMLElement>(".ns-inputbar");
  const send = mount.querySelector<HTMLButtonElement>("#ns-send");
  const msgs = mount.querySelector<HTMLElement>("#ns-msgs");
  if (!bar || !send || bar.querySelector(".bb-cancel")) return;

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "bb-cancel";
  cancel.textContent = "Cancel";
  cancel.hidden = true;
  cancel.setAttribute("aria-label", "Cancel the running reply");
  send.before(cancel);

  // The send button's "click" also reaches the runtime while it is disabled from a script.
  send.addEventListener(
    "click",
    (event) => {
      const { active, limitWait } = chatActivity.getState();
      if (!active) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Waiting out the AI provider's limit: the new message replaces the waiting one.
      // The waiting turn stops (a note says it wasn't answered) and this message is sent
      // as a turn of its own, which code answers at once when it can.
      const input = mount.querySelector<HTMLInputElement | HTMLTextAreaElement>("#ns-input");
      const text = input?.value.trim();
      if (limitWait && input && text) {
        input.value = "";
        chatActivity.setState({ afterLimit: text });
        cancelTurn();
      }
    },
    true,
  );
  cancel.addEventListener("click", () => {
    // A partner card still waiting is declined, so nothing is sent.
    mount.querySelector<HTMLButtonElement>('.ns-consent button[data-d="decline"]')?.click();
    cancelTurn();
    mount.querySelector<HTMLElement>("#ns-input")?.focus();
  });

  const apply = (active: boolean, limitWait = false) => {
    send.disabled = active && !limitWait;
    send.textContent = "Send";
    send.title = !active
      ? "Send"
      : limitWait
        ? "Send a new message instead of waiting"
        : "Wait for the reply, or press Cancel";
    cancel.hidden = !active;
    msgs?.setAttribute("aria-busy", String(active));
    if (!active && (document.activeElement === cancel || document.activeElement === document.body))
      mount.querySelector<HTMLElement>("#ns-input")?.focus({ preventScroll: true });
  };
  apply(chatActivity.getState().active, chatActivity.getState().limitWait);
  // The runtime renames the button to "Update" while a turn runs; keep it "Send".
  new MutationObserver(() => {
    if (send.textContent !== "Send") send.textContent = "Send";
  }).observe(send, { childList: true, characterData: true, subtree: true });
  return chatActivity.subscribe((s, before) => {
    if (s.active !== before.active || s.limitWait !== before.limitWait)
      apply(s.active, s.limitWait);
  });
}

/**
 * Follow new messages unless the coordinator scrolled up to read. Then a button says a
 * new message arrived, and the view stays where they are reading.
 */
export function installScrollFollow(mount: HTMLElement) {
  const msgs = mount.querySelector<HTMLElement>("#ns-msgs");
  if (!msgs || msgs.dataset.follow) return;
  msgs.dataset.follow = "true";
  msgs.setAttribute("role", "log");
  msgs.setAttribute("aria-live", "polite");
  msgs.setAttribute("aria-relevant", "additions");
  msgs.setAttribute("aria-label", "Conversation");
  // The transcript scrolls, so the keyboard can reach and scroll it too.
  msgs.tabIndex = 0;

  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = "bb-new-message";
  pill.textContent = "New message";
  pill.hidden = true;
  msgs.after(pill);

  const atBottom = () => msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 24;
  let follow = true;
  let reading = 0;
  let userScroll = 0;
  const mark = () => (userScroll = Date.now());
  for (const type of ["wheel", "touchmove", "pointerdown"])
    msgs.addEventListener(type, mark, { passive: true });
  msgs.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(e.key)) mark();
  });
  msgs.addEventListener("scroll", () => {
    if (Date.now() - userScroll < 800) {
      // The coordinator moved the view.
      follow = atBottom();
      reading = msgs.scrollTop;
      if (follow) pill.hidden = true;
    } else if (!follow && Math.abs(msgs.scrollTop - reading) > 1) {
      // Code jumped to the end while they read: stay where they are.
      msgs.scrollTop = reading;
    }
  });
  new MutationObserver(() => {
    if (follow) msgs.scrollTop = msgs.scrollHeight;
    else {
      msgs.scrollTop = reading;
      pill.hidden = false;
    }
  }).observe(msgs, { childList: true, subtree: true, characterData: true });
  pill.addEventListener("click", () => {
    follow = true;
    pill.hidden = true;
    msgs.scrollTop = msgs.scrollHeight;
    mount.querySelector<HTMLElement>("#ns-input")?.focus({ preventScroll: true });
  });
}

/** All of the above, once the runtime has rendered its chat. */
export function installChatFeel(mount: HTMLElement) {
  upgradeInput(mount);
  installTurnControls(mount);
  installScrollFollow(mount);
}
