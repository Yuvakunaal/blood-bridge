import { chatActivity } from "./chat.js";
import { waitingText } from "./provider-messages.js";
interface ProgressEvent {
  phase: string;
  kind: string;
  tool?: string;
  agent?: string;
}

const descriptions = new Map([
  ["website_get_desk_state", "Checking the request"],
  ["website_draft_request", "Drafting the request"],
  ["website_compatible_groups", "Checking compatible groups"],
  ["website_record_offer", "Checking the offer"],
  ["website_rank_offers", "Ranking the offers"],
  ["website_sign_off_request", "Waiting for doctor confirmation"],
  ["request_signoff", "Preparing the request for sign-off"],
  ["northgate_blood_centre", "Asking Northgate for stock"],
  ["website_get_stock", "Checking Northgate stock"],
  ["bank_desk", "Checking Northgate stock"],
]);

const mixed: Record<string, string> = {
  "Checking the request": "Request check ho rahi hai",
  "Drafting the request": "Draft ban raha hai",
  "Checking compatible groups": "Compatible groups check ho rahe hain",
  "Checking the offer": "Offer check ho raha hai",
  "Ranking the offers": "Offers ki ranking ho rahi hai",
  "Waiting for doctor confirmation": "Doctor ki confirmation ka intezaar hai",
  "Preparing the request for sign-off": "Sign-off ki taiyaari ho rahi hai",
  "Asking Northgate for stock": "Northgate se stock pooch rahe hain",
  "Checking Northgate stock": "Northgate ka stock check ho raha hai",
  "Writing the reply": "Jawab likh rahe hain",
};
export function displayProgress(text: string) {
  return chatActivity.getState().hinglish ? (mixed[text] ?? text) : text;
}

export function progressText(event: ProgressEvent) {
  if (event.kind === "run" && event.phase === "end") return "";
  if (event.phase === "start")
    return descriptions.get(event.tool ?? event.agent ?? "") ?? "Checking the request";
  if (event.kind === "tool" && event.phase === "end")
    return event.tool === "northgate_blood_centre" ? "Checking the offer" : "Writing the reply";
  return undefined;
}

// Keep progress outside the scrolling transcript. Never project raw tool text.
export function installProgress(mount: HTMLElement, trace?: EventTarget) {
  const line = document.createElement("div");
  line.className = "bb-progress";
  line.setAttribute("role", "status");
  mount.querySelector(".ns-inputbar")?.before(line);
  let waiting = false;
  trace?.addEventListener("event", (event) => {
    const detail = (event as CustomEvent<ProgressEvent>).detail;
    if (waiting) return;
    if (!["run", "agent", "tool"].includes(detail.kind)) return;
    const text = progressText(detail);
    if (text !== undefined) line.textContent = displayProgress(text);
  });

  const copy = document.createElement("span");
  const cancelButton = document.createElement("button");
  cancelButton.type = "button";
  cancelButton.textContent = "Cancel";
  return (seconds: number, cancel: () => void) => {
    waiting = seconds > 0;
    if (!waiting) {
      line.textContent = displayProgress("Checking the request");
      cancelButton.onclick = null;
      return;
    }
    if (!line.contains(copy)) line.replaceChildren(copy, cancelButton);
    copy.textContent = chatActivity.getState().hinglish
      ? "AI provider busy hai. Dobara koshish kar rahe hain…"
      : waitingText();
    cancelButton.onclick = cancel;
  };
}
