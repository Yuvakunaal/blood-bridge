// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatActivity } from "../src/chat.js";
import { installTurnControls, upgradeInput } from "../src/chat-input.js";

function mount() {
  document.body.innerHTML = `<div id="m"><div id="ns-msgs"></div><div class="ns-inputbar">
    <input id="ns-input" class="ns-input" placeholder="Type a request…" /><button id="ns-send">Send</button></div></div>`;
  const root = document.getElementById("m")!;
  const old = root.querySelector<HTMLInputElement>("#ns-input")!;
  const send = root.querySelector<HTMLButtonElement>("#ns-send")!;
  return { root, old, send };
}

afterEach(() => chatActivity.setState({ active: false }));

describe("the chat input", () => {
  it("is a textarea the runtime still reads and writes through its own input", () => {
    const { root, old } = mount();
    const area = upgradeInput(root)!;
    expect(root.querySelector("#ns-input")).toBe(area);
    expect(area.tagName).toBe("TEXTAREA");
    area.value = "2 units O neg";
    expect(old.value).toBe("2 units O neg"); // what the runtime sends
    old.value = "";
    expect(area.value).toBe(""); // the runtime clears it after sending
    old.placeholder = "Add guidance while the agents work…";
    expect(area.placeholder).toBe("Wait for the reply, or press Cancel.");
  });

  it("Enter sends; Shift+Enter does not", () => {
    const { root, send } = mount();
    const area = upgradeInput(root)!;
    const click = vi.fn();
    send.addEventListener("click", click);
    area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true }));
    expect(click).not.toHaveBeenCalled();
    area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }));
    expect(click).not.toHaveBeenCalled();
    const enter = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    area.dispatchEvent(enter);
    expect(click).toHaveBeenCalledTimes(1);
    expect(enter.defaultPrevented).toBe(true);
  });

  it("while a turn runs, Send is off, Cancel shows, and a click on Send reaches nothing", () => {
    const { root, send } = mount();
    upgradeInput(root);
    installTurnControls(root);
    const cancel = root.querySelector<HTMLButtonElement>(".bb-cancel")!;
    expect(cancel.hidden).toBe(true);
    const runtime = vi.fn();
    send.addEventListener("click", runtime);
    chatActivity.setState({ active: true });
    expect(send.disabled).toBe(true);
    expect(cancel.hidden).toBe(false);
    expect(root.querySelector("#ns-msgs")!.getAttribute("aria-busy")).toBe("true");
    send.disabled = false; // a script can still click it
    send.click();
    expect(runtime).not.toHaveBeenCalled();
    chatActivity.setState({ active: false });
    expect(send.disabled).toBe(false);
    expect(cancel.hidden).toBe(true);
  });
});

it("a queued follow-up is sent as the coordinator once the turn has ended", async () => {
  const { chatActivity, continuePlan } = await import("../src/chat.js");
  document.body.innerHTML =
    '<div class="ns-inputbar" data-turn-active="true"><textarea id="ns-input"></textarea><button id="ns-send">Send</button></div>';
  const sent: string[] = [];
  const input = document.querySelector<HTMLTextAreaElement>("#ns-input")!;
  document.querySelector("#ns-send")!.addEventListener("click", () => sent.push(input.value));
  chatActivity.setState({ followUp: "Sign it off and ask Northgate for compatible units" });
  expect(continuePlan()).toBe(true);
  expect(chatActivity.getState().followUp).toBeNull();
  await new Promise((r) => setTimeout(r, 150));
  expect(sent).toEqual([]); // the runtime is still finishing its turn
  document.querySelector<HTMLElement>(".ns-inputbar")!.dataset.turnActive = "false";
  await new Promise((r) => setTimeout(r, 250));
  expect(sent).toEqual(["Sign it off and ask Northgate for compatible units"]);
});
