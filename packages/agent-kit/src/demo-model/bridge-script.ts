import { bankScript } from "./bank-script.js";
import {
  bankFacts,
  call,
  offScript,
  prefix,
  receipt,
  reviewQuery,
  steps,
  stockQuery,
  type Input,
  type Message,
  type Reply,
} from "./protocol.js";

interface Desk {
  status: string;
  version: number;
  signedOffAt: string | null;
  request: { recipient: string; units: number } | null;
  now: { iso: string };
  banks: { bankId: string; bankName: string; travelMinutes: number; page: string }[];
}
interface Rank {
  ranked: {
    offer: { unitsAvailable: number; travelMinutes: number };
    exactMatch: boolean;
    coversAll: boolean;
    stale: boolean;
  }[];
}
const read = "website_get_desk_state";
const failed = prefix + "The step could not be completed. Check the desk and try again.";
function signed(state?: Desk) {
  return state?.status === "signed_off" && !!state.signedOffAt;
}

function search(results: Message[], state: Desk): Reply {
  if (!signed(state)) return prefix + "Sign off the request before asking Northgate.";
  if (results.length === 1)
    return call("website_compatible_groups", { group: state.request?.recipient });
  const donors = receipt<{ donors: string[] }>(results[1])?.donors;
  if (!donors?.includes("O-")) return failed;
  if (results.length === 2) return call("northgate_blood_centre", { request: stockQuery });
  const bank = state.banks.find((b) => b.bankId === "northgate");
  if (!bank) return failed;
  if (results.length === 3) {
    const answer = results[2]!.content;
    if (answer.startsWith("The user declined"))
      return (
        prefix + "Contact declined. No stock was requested. Select Ask Northgate to try again."
      );
    try {
      const { text } = JSON.parse(answer);
      if (!text?.startsWith(prefix + "{")) return failed;
      const row = JSON.parse(text.slice(prefix.length));
      if (row.group !== "O-" || !(row.unitsAvailable > 0)) return failed;
      return call("website_record_offer", {
        bankId: bank.bankId,
        bankName: bank.bankName,
        travelMinutes: bank.travelMinutes,
        group: row.group,
        unitsAvailable: row.unitsAvailable,
        earliestExpiry: row.earliestExpiry,
        updatedAt: row.updatedAt,
      });
    } catch {
      return failed;
    }
  }
  if (!receipt(results[3])) return failed;
  if (results.length === 4) return call("website_rank_offers");
  const top = receipt<Rank>(results[4])?.ranked[0];
  if (!top) return prefix + "No offer met the request. Check the excluded offers.";
  return (
    prefix +
    `${bank.bankName} has ${top.offer.unitsAvailable} ${top.offer.unitsAvailable === 1 ? "unit" : "units"} of O-negative red cells, ${top.offer.travelMinutes} minutes away. ${top.exactMatch ? "Exact match" : "Compatible substitute"}, ${top.coversAll ? "full supply" : "partial supply"}, ${top.stale ? "stock needs rechecking" : "fresh stock"}. See the ranked offer on the desk. [Open ${bank.bankName}](${bank.page}) to see the staff page.`
  );
}

/**
 * A bank's front agent, asked by Ask banks, replies from its stock checker's result with
 * no tools: one sentence in the form the desk checks ("Riverside has 8 O− available.").
 * The rows come from the bank's own stock read; the script only words them.
 */
function bankReply(prompt: string): Reply {
  const short = /Use "(.+?) has <counts> available\."/.exec(prompt)?.[1];
  const rows = /Stock checker result for [^:]+: (\[.*?\])\. Write/s.exec(prompt)?.[1];
  if (!short || !rows) return failed;
  try {
    const list = JSON.parse(rows) as { group: string; units: number }[];
    const counts = list.map((r) => `${r.units} ${r.group.replace("-", "−")}`).join(", ");
    return `${short} has ${counts} available.`;
  } catch {
    return failed;
  }
}

export function script(input: Input): Reply {
  // A reply call with no tools omits the field altogether.
  const names = (input.tools ?? []).map((t) => t.function.name);
  const start = input.messages.findLastIndex((m) => m.role === "user");
  const prompt = input.messages[start]?.content;
  // The stock facts are the last message of a bank's reply call, after the desk's question.
  const facts = input.messages.at(-1)?.content;
  if (!names.length && facts?.includes(bankFacts)) return bankReply(facts);
  const results = input.messages.slice(start + 1).filter((m) => m.role === "tool");
  if (names.includes("website_get_stock"))
    return prompt === stockQuery ? bankScript(results) : offScript;
  // Northgate's front agent hands the stock question to its stock agent, then relays it.
  if (names.includes("stock_checker")) {
    if (prompt !== stockQuery) return offScript;
    if (!results.length) return call("stock_checker", { request: stockQuery });
    // An agent's reply arrives as {"text": …}; relay its text unchanged.
    try {
      const { text } = JSON.parse(results[0]!.content) as { text?: unknown };
      return typeof text === "string" ? text : failed;
    } catch {
      return failed;
    }
  }
  const reviewing = names.includes("website_sign_off_request");
  if (reviewing ? prompt !== reviewQuery : !steps.some((s) => s === prompt)) return offScript;
  if (!results.length) return call(read);
  const state = receipt<Desk>(results[0]);
  if (!state) return failed;
  if (reviewing) {
    if (state.status !== "draft") return failed;
    if (results.length === 1)
      return call("website_sign_off_request", { expectedVersion: state.version });
    return signed(receipt<Desk>(results[1]))
      ? prefix + "Signed off."
      : prefix + "Sign-off was not confirmed.";
  }
  if (prompt === steps[0]) {
    if (state.status !== "empty") return failed;
    if (results.length === 1) {
      const at = new Date(Date.parse(state.now.iso) + 2 * 3600000);
      at.setSeconds(0, 0);
      return call("website_draft_request", {
        group: "O-",
        units: 2,
        urgency: "urgent",
        neededBy: at.toISOString(),
      });
    }
    const draft = receipt<{ request: { recipient: string; neededBy: string } }>(results[1]);
    if (!draft) return failed;
    if (results.length === 2)
      return call("website_compatible_groups", { group: draft.request.recipient });
    const groups = receipt<{ display: string[] }>(results[2]);
    if (!groups?.display?.length) return failed;
    return (
      prefix +
      `The draft requests 2 units of O-negative red cells by ${draft.request.neededBy}. Compatible donor groups: ${groups.display.join(", ")}. Review the form, then select Sign off.`
    );
  }
  if (state.request?.recipient !== "O-" || state.request.units !== 2)
    return prefix + "The request changed. Exit and restart the demo.";
  if (prompt === steps[1]) {
    if (results.length === 1 && state.status === "draft")
      return call("request_signoff", { request: reviewQuery });
    if (results.length === 2) return call(read);
    return signed(receipt<Desk>(results.at(-1)))
      ? prefix + "Signed off. Select Ask banks to review what will be shared with each bank."
      : prefix + "The draft was not signed. Select Sign off to review it again.";
  }
  return search(results, state);
}
