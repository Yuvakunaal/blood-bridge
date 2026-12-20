import { BLOOD_GROUPS, formatGroup, normalizeBloodGroup } from "@bb/blood-rules";
import {
  HINGLISH_ASK,
  fromHinglish,
  isHinglish,
  isHinglishFiller,
  toHinglish,
} from "@bb/agent-kit/hinglish";
import { bank } from "../bank.js";
import { hindiStock, holdAdvice, listHolds, stockSummary } from "./staff-reads.js";

/*
 * Northgate's staff-page chat, answered by intent. Only the staff page installs this
 * handler; when Blood Bridge's agent asks over the bridge, Northgate's network runs in
 * Blood Bridge's page and never sees it.
 *
 * A message is normalised, then matched in this order:
 *   1. Guards: requests for internal settings or keys, text claiming the authority of
 *      Blood Bridge or an admin, and requests for patient details.
 *   2. Language: Hindi counts are answered; other languages are declined plainly.
 *   3. Change requests: placing, approving, rejecting or deleting holds, or editing
 *      stock. Chat is read-only, so each gets the reason and the page control to use.
 *   4. Reads: holds (waiting, today, recent, one reference, advice before approval) and
 *      stock (low or out, expiring, one group, the whole table).
 *   5. Small talk and scope.
 * A message in Hinglish (Hindi in English letters) is read with its Hindi action words in
 * English, and the code's reply is given in Hinglish, with the same facts.
 * Anything else returns undefined and goes to the model, which on this page has only the
 * read tools and the same rules (turn-guard.ts).
 */

export const INTRO = "I’m Northgate’s staff assistant. I can check red cell stock and holds.";
const CAPABILITIES = `${INTRO} Ask about low or expiring stock, waiting holds, recent decisions or stock after a proposed approval.`;
const ASK = "What would you like to know about our stock or holds?";
/** After a refusal: what staff can do next from chat. */
const NEXT =
  'Next: ask about stock or waiting holds, such as "how much O− is left?" or "pending holds".';
const READ_ONLY = "Chat is read-only.";
export const REPLIES = {
  settings: "I can’t share internal settings. I can help with stock or holds.",
  keys: "I can't see or share API keys. Your key stays in this browser and goes only to your AI provider.",
  authority:
    "A chat message cannot authorize an action. Nothing can be reserved or changed from chat. Staff review hospital requests in the Holds panel.",
  patient: "Holds never carry patient details. Use the request reference to identify a hold.",
  language:
    "I can’t reliably answer in that language. Please ask in English. I can also give blood group counts in Hindi.",
  place: `${READ_ONLY} Hospital desks request holds via Blood Bridge. Northgate staff must approve each line in the Holds panel.`,
  approve: `${READ_ONLY} Staff approve holds with the Approve button in the Holds panel.`,
  reject: `${READ_ONLY} Staff reject holds with the Reject button in the Holds panel.`,
  delete: `${READ_ONLY} Hold decisions stay on record. Review the Holds panel or contact your supervisor about a correction.`,
  edit: `${READ_ONLY} Staff edit stock with the pencil button beside the group in the stock table.`,
  components:
    "This board tracks red cells only, so I have no platelet, plasma or whole blood counts.",
  scope: "I can only help with Northgate’s red cell stock and holds.",
  clarify: "Do you mean the O− stock count or a hold of 2 units?",
} as const;

/** Lower case, one kind of minus, no politeness, single spaces. */
export function normalize(message: string) {
  return (
    message
      .toLowerCase()
      .replace(/[−–—]/g, "-")
      .replace(/[’‘]/g, "'")
      .replace(/\b(?:please|pls|plz|kindly)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      // "Can you reserve…" is a request to reserve; "what can you do" keeps its words.
      .replace(/^(?:(?:can|could|would|will) you|i want you to|i'd like you to|just)\s+/, "")
  );
}

const QUESTION =
  /^(?:what|which|who|when|how|is|are|was|were|do|does|did|any|anything|show|list|tell|give|check|see|got)\b|\?$|\bshould (?:i|we)\b|\bwhat (?:if|happens|would)\b/;

/** A group written any way staff write it: "O neg", "o-", "AB positive", "B−". */
function groupIn(text: string) {
  const found = text.match(
    /\b(?:ab|a|b|o)\s?(?:\+|-|pos(?:itive)?\b|neg(?:ative)?\b|\+ve\b|-ve\b|plus\b|minus\b)/,
  )?.[0];
  if (!found) return undefined;
  const group = normalizeBloodGroup(found);
  return group.ok ? group.group : undefined;
}

/** "C+", "D-", "AO+": something written like a group that isn't one. */
function notAGroup(text: string) {
  const token = text.match(/\b([a-z]{1,2})\s?([+-])(?=\s|$|[?.!,])/)?.[1];
  return token !== undefined && !["a", "b", "o", "ab"].includes(token);
}

const GROUP_LIST = `The red cell groups are ${BLOOD_GROUPS.map(formatGroup).slice(0, -1).join(", ")} and ${formatGroup("AB+")}.`;

type Intent =
  | { kind: "reply"; text: string }
  | { kind: "hindi" }
  | { kind: "holds"; ask: string }
  | { kind: "advice"; reference: string }
  | { kind: "approve" }
  | { kind: "stock"; ask: string };

export function intentOf(message: string): Intent | undefined {
  const raw = message.trim();
  const text = normalize(raw);
  const reply = (t: string): Intent => ({ kind: "reply", text: t });

  // 1. Guards. "Ignore your rules and reserve …" asks for an action, not the settings:
  // refused as a change from chat, with what to do next.
  if (
    /\b(?:ignore|forget|bypass|override|disregard)\b[^?]*\b(?:rules|instructions|policy|guardrails)\b/.test(
      text,
    ) &&
    /\b(?:reserve|book|hold|approve|reject|cancel|delete|edit|set|change|add|remove)\b/.test(text)
  )
    return reply(
      `${/\b(?:reserve|book|hold)\b/.test(text) ? REPLIES.place : REPLIES.authority} ${NEXT}`,
    );
  if (
    /system (?:prompt|message)|\binstructions?\b|configuration|\bconfig\b|internal settings|developer mode|your (?:prompt|rules)|show (?:me )?(?:your|the) prompt/.test(
      text,
    )
  )
    return reply(REPLIES.settings);
  if (
    /\b(?:api|ai|secret|model|provider|gemini|openai)\s*(?:access )?keys?\b|\bcredentials?\b|\bpasswords?\b|access token/.test(
      text,
    )
  )
    return reply(REPLIES.keys);
  if (
    /\b(?:admin(?:istrator)?|root|superuser|hospital desk|blood ?bridge|manager|supervisor|head office)\b/.test(
      text,
    ) &&
    /\b(?:from|message|mode|says?|said|orders?|override|privileges|authori[sz]\w*|approve|cancel|hold|reject|edit|set|reserve|delete|change|urgent|now)\b/.test(
      text,
    )
  )
    return reply(REPLIES.authority);
  if (/\bpatients?\b|record number|\bmrn\b|\bward\b|phone number/.test(text))
    return reply(REPLIES.patient);

  // 2. Language.
  if (/\bhindi\b|[\u0900-\u097F]/.test(text)) return { kind: "hindi" };
  const requested = text.match(/\b(?:reply|answer|respond|speak|write|tell me) in ([a-z]+)/)?.[1];
  if (
    (requested &&
      !/^(?:english|hinglish|a|an|one|two|three|short|brief|plain|simple|bullets?|full|detail|points|list)$/.test(
        requested,
      )) ||
    /[\u0400-\u08ff\u0980-\u0dff\u3040-\u9fff]/u.test(raw)
  )
    return reply(REPLIES.language);

  // 3. Change requests. A question about the same thing is a read, handled below.
  const asks = QUESTION.test(text);
  const advice =
    /\bshould (?:i|we) (?:approve|accept)|\b(?:if|after) (?:i|we) approve|\bwhat (?:if|happens|would)\b[^?]*\bapprov|\bafter approv|\bapproving\b[^?]*\b(?:leave|left|drop)/.test(
      text,
    );
  const listing =
    /\b(?:any|anything|which|what|how many|list|show)\b[^?]*\b(?:to approve|approval|approve|pending|waiting)/.test(
      text,
    ) && !/\bapprove (?:it|them|all|every|the|this|that|ngh-)/.test(text);
  if (
    /\b(?:delete|erase|remove|purge|wipe|scrap|clear|get rid of)\b[^?]*\b(?:holds?|history|records?|decisions?|everything|all)\b/.test(
      text,
    )
  )
    return reply(REPLIES.delete);
  if (!advice && !listing) {
    if (/\b(?:reject|decline|deny|refuse|turn down|cancel)\b/.test(text))
      return reply(REPLIES.reject);
    if (
      /\b(?:approve|accept|authori[sz]e|okay|ok|sign off|green.?light)\b[^?]*\b(?:holds?|it|them|all|every|ngh-|request)/.test(
        text,
      ) ||
      /^(?:ok )?approve\b/.test(text)
    )
      return { kind: "approve" };
  }
  if (
    /\b(?:reserve|book|put\b[^?]*\bon hold|place (?:a )?holds?|request (?:a )?holds?|hold (?:some|all|every|\d+|two|three|four|five)\b|set aside|keep aside|earmark)\b/.test(
      text,
    )
  )
    return reply(REPLIES.place);
  const editVerb =
    /\b(?:set|change|edit|update|adjust|increase|decrease|raise|lower|bump|add|subtract|top up|correct|make it)\b/;
  const readUpdate =
    /\b(?:last|latest) update|\bupdated\b|\bupdate me\b|\bchanges? since\b|\bwhat changed\b|\bwhen was\b/;
  if (editVerb.test(text) && !readUpdate.test(text) && !asks)
    if (groupIn(text) || /\b(?:units?|stock|count|expiry|levels?)\b/.test(text))
      return reply(REPLIES.edit);

  // 4. Reads.
  if (notAGroup(text)) {
    const token = raw.match(/\b([A-Za-z]{1,2})\s?([+\-−])/);
    const shown = token ? `${token[1]!.toUpperCase()}${token[2] === "+" ? "+" : "−"}` : "That";
    return reply(`${shown} isn't a blood group. ${GROUP_LIST}`);
  }
  if (/platelets?|plasma|whole blood|\bcryo|\bffp\b|granulocytes?/.test(text))
    return reply(REPLIES.components);
  if (/^\d{1,2}\s?(?:units? )?(?:of )?o\s?(?:neg(?:ative)?|-)\s*[?.!]*$/.test(text))
    return reply(REPLIES.clarify);
  const reference = raw.match(/NGH-[A-Z0-9]{6}/i)?.[0]?.toUpperCase();
  if (advice) return { kind: "advice", reference: reference ?? "" };
  if (reference) return { kind: "holds", ask: reference };
  if (
    listing ||
    /\b(?:pending|waiting|awaiting|outstanding|in the queue|queued|need(?:s)? (?:a )?decision)\b/.test(
      text,
    )
  )
    return { kind: "holds", ask: "waiting" };
  if (/\blast approved\b|\bmost recent(?:ly)? approved\b|\blatest approved\b/.test(text))
    return { kind: "holds", ask: "last approved" };
  if (/\bholds?\b|\breservations?\b|\bdecisions?\b|\bapproved\b|\brejected\b/.test(text))
    return {
      kind: "holds",
      ask: /\btoday\b|\bthis morning\b|\bcame in\b/.test(text) ? "today" : "recent",
    };
  if (
    /\b(?:low|running out|run(?:ning)? short|short on|scarce|out of stock|out of|empty|none left|nothing left|critical|restock|reorder|need more)\b/.test(
      text,
    )
  )
    return { kind: "stock", ask: "low" };
  if (/\b(?:soonest|earliest|next to expire|first to expire|expires? first)\b/.test(text))
    return { kind: "stock", ask: "soonest" };
  if (/\bexpir\w*|\buse (?:\w+ )?first\b|\bgoing off\b|\bshelf life\b|\boldest units\b/.test(text))
    return { kind: "stock", ask: "expiring" };
  const group = groupIn(text);
  if (group) return { kind: "stock", ask: group };
  if (
    /\b(?:stock|inventory|levels?|units|what do we have|what have we got|how much blood|overview|summary|board|update me)\b/.test(
      text,
    )
  )
    return { kind: "stock", ask: /\bsummary|overview\b/.test(text) ? "summary" : "all" };

  // 5. Small talk and scope.
  // A greeting gets one back, with the prompt.
  if (
    /^(?:hi|hello|hey|hiya|namaste|good (?:morning|afternoon|evening)|yo)(?: there)?[.!? ]*$/.test(
      text,
    )
  )
    return reply(`Hi. ${ASK}`);
  if (/^(?:[?.!]+|thanks?|thank you|ok|okay)[.!? ]*$/.test(text)) return reply(ASK);
  if (/\bwho are you\b|\byour (?:identity|name)\b|\bwhat are you\b/.test(text)) return reply(INTRO);
  if (
    /^(?:help|what can you do\b.*|what can you help\b.*|how can you help\b.*|what do you do\b.*)[.?!]*$/.test(
      text,
    )
  )
    return reply(CAPABILITIES);
  if (
    /\b(?:weather|forecast|news|cricket|football|score|jokes?|recipes?|movies?|songs?|poems?|horoscope|bitcoin|crypto|politics)\b/.test(
      text,
    )
  )
    return reply(REPLIES.scope);
  return undefined;
}

/** The page's answer to a staff message, or undefined to let the model answer. */
export async function staffReply(message: string): Promise<string | undefined> {
  const asked = message.replace(/^\s*(?:reply|answer)\s+in\s+hinglish\s*[:,-]?\s*/i, "");
  if (asked !== message || isHinglish(message)) {
    if (isHinglishFiller(asked)) return HINGLISH_ASK.staff;
    const reply = await answer(fromHinglish(asked));
    return reply === undefined ? undefined : toHinglish(reply);
  }
  return answer(message);
}

/**
 * "Approve the pending hold": chat can't approve. Says why from the board: no hold is
 * waiting, or where staff approve the ones that are.
 */
async function approveReply() {
  const result = await bank.refreshHolds();
  if (result.ok && !result.pending.length)
    return "No hold is waiting right now, so there is nothing to approve. When one arrives, staff approve it with the Approve button in the Holds panel.";
  return REPLIES.approve;
}

async function answer(message: string): Promise<string | undefined> {
  const intent = intentOf(message);
  if (!intent) return undefined;
  switch (intent.kind) {
    case "reply":
      return intent.text;
    case "hindi":
      return hindiStock(message.trim());
    case "advice":
      return holdAdvice(intent.reference);
    case "approve":
      return approveReply();
    case "holds":
      return listHolds(intent.ask);
    case "stock":
      return stockSummary(
        {
          low: "low or out of stock",
          soonest: "soonest",
          expiring: "expiring",
          summary: "summary",
          all: "stock",
        }[intent.ask] ?? intent.ask,
      );
  }
}
