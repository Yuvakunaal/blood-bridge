/*
 * Activity in the words staff use: names instead of agent and tool ids, seconds instead of
 * milliseconds, time spent waiting for the visitor kept apart from working time, and none
 * of the runtime's instructions to the model. Display only: consent and calls are unchanged.
 */

const LABELS: Record<string, string> = {
  bridge_desk: "Hospital desk",
  bank_desk: "Stock desk",
  stock_checker: "Stock checker",
  request_signoff: "Doctor review",
  riverside_blood_bank: "Riverside Blood Bank",
  hillview_blood_centre: "Hillview Blood Centre",
  northgate_blood_centre: "Northgate Blood Centre",
  website_get_desk_state: "Read request",
  website_draft_request: "Draft request",
  website_answer_question: "Answer question",
  website_stop_request: "Stop or change request",
  website_compatible_groups: "Check compatible groups",
  website_record_offer: "Record offer",
  website_rank_offers: "Rank offers",
  website_prepare_hold: "Prepare hold",
  website_sign_off_request: "Confirm sign-off",
  website_get_stock: "Read stock",
  website_request_hold: "Place hold",
  website_get_hold_status: "Check hold status",
  website_list_holds: "List holds",
  website_stock_summary: "Summarize stock",
  website_hold_advice: "Review holds",
  website_stock_edits: "Read stock edits",
};

export const activityLabel = (name: string | undefined) => LABELS[name ?? ""];

/** "0.1 s", "12.4 s", "1 min 20 s". */
export function seconds(ms: number): string {
  if (ms < 100) return "0.1 s";
  if (ms < 59_950) return `${(ms / 1000).toFixed(1)} s`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}

/** The runtime's notes to the model, without the instructions, said to the visitor. */
export function plainReason(text: string): string {
  return text
    .replace(/\s*(?:Proceed|Continue) with(?:out it| available results)\b[^.\n]*\.?/g, "")
    .replace(
      /The user declined to (?:contact|send this request to) [^\s]+?\.?(?=\s|$)/g,
      "You declined contact, so nothing was sent.",
    );
}

/** One line of the runtime's own agent map or event log, in the same words. */
export function plainLine(text: string): string {
  return plainReason(text)
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (name) => LABELS[name] ?? name)
    .replace(/\b(\d+) ?ms\b/g, (_, ms: string) => seconds(Number(ms)));
}

/** The runtime draws the map and log itself and is never edited, so reword what it drew. */
export function installPlainActivity(mount: HTMLElement): void {
  const reword = (root: Node) => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      if (!node.parentElement?.closest(".ns-tbox, .ns-line")) continue;
      const plain = plainLine(node.data);
      if (plain !== node.data) node.data = plain;
    }
  };
  // Only added elements: rewording changes text, so it never triggers itself.
  new MutationObserver((changes) => {
    for (const { addedNodes } of changes) for (const node of addedNodes) reword(node);
  }).observe(mount, { childList: true, subtree: true });
  reword(mount);
}

interface Wait {
  /** A bank's own window, not a card or dialog on this page. */
  window: boolean;
  start: number;
  end?: number;
}
let waits: Wait[] = [];

/** Mark the start of a wait for the visitor, such as an open consent card. Call to end it. */
export function startWaiting(window = false): () => void {
  const wait: Wait = { window, start: performance.now() };
  waits = [...waits.slice(-99), wait];
  return () => {
    wait.end ??= performance.now();
  };
}

/** How long the visitor was waited for between two moments, overlaps counted once. */
export function waitedBetween(start: number, end: number, windowOnly = false): number {
  let total = 0;
  let covered = start;
  for (const wait of [...waits].sort((a, b) => a.start - b.start)) {
    if (windowOnly && !wait.window) continue;
    const from = Math.max(wait.start, covered);
    const to = Math.min(wait.end ?? end, end);
    if (to <= from) continue;
    total += to - from;
    covered = to;
  }
  return total;
}

/**
 * A finished step's own time and the visitor's, as text. Nothing while it still runs.
 * Banks are asked side by side, so a card open for one bank is never charged to another:
 * a bank's step waits only for its own window, and a call to a bank waits until `contact`,
 * when consent let it reach the bank.
 */
export function stepTimes(
  span?: { startedAt: number; durationMs?: number },
  { atBank = false, contact }: { atBank?: boolean; contact?: number | undefined } = {},
) {
  if (span?.durationMs === undefined) return { work: null, waiting: null };
  const end = span.startedAt + span.durationMs;
  const waited =
    contact === undefined
      ? waitedBetween(span.startedAt, end, atBank)
      : contact - span.startedAt + waitedBetween(contact, end, true);
  return {
    work: seconds(span.durationMs - waited),
    waiting: waited >= 100 ? seconds(waited) : null,
  };
}
