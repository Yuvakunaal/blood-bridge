import {
  allocation,
  quantities,
  ambiguousHour,
  applyChoice,
  atLocalTime,
  namesDay,
  formatGroup,
  formatFromNow,
  formatWhen,
  MAX_UNITS,
  namesEmergency,
  namesUrgency,
  nextQuestion,
  normalizeBloodGroup,
  readable,
  resolveSpokenTime,
  spokenUnits,
  timeText,
  type BloodGroup,
  type Choice,
  type ChoicePatch,
  type Question,
  type RequestDraft,
  type Urgency,
} from "@bb/blood-rules";
import { URGENCIES } from "@bb/schemas";
import { createStore, type StoreApi } from "zustand/vanilla";
import { chatActivity } from "@bb/agent-kit";
import { comparison, comparisonStatus, type Comparison } from "./comparison.js";
import { NORTHGATE } from "../sites.js";
import { desk as sharedDesk, type DeskHold, type DeskStore } from "./store.js";

/** "Northgate Blood Centre" -> "Northgate". */
const shortBank = (name: string) => name.replace(/ (?:Blood Centre|Blood Bank)$/, "");
/** Banks whose own site takes holds from this desk. Others are reserved by phone. */
const takesHolds = (bankId: string) => bankId === NORTHGATE.id;

/*
 * The conversation around the desk: what the coordinator has said so far, the one open
 * question, and the checks they accepted (docs/chat-design.md). Code decides here; the
 * model only turns free text into the fields below. Tab memory only, never stored, and
 * never patient details.
 *
 * Every draft goes through draft(): from the assistant's draft_request action, or from a
 * choice the coordinator clicks (choose()). Both run the same checks and save through the
 * desk store, which still applies the hard rules.
 */

export interface ConversationState {
  chatReset?: number;
  /** Fields understood so far, before they are saved. Null when nothing is pending. */
  pending: RequestDraft | null;
  /** The one open question, with its choices. */
  question: Question | null;
  /** Question keys the coordinator accepted for this request. */
  accepted: string[];
  /** The needed-by time as the coordinator typed it, for the ambiguity check. */
  neededByText?: string | undefined;

  /** A second request from the same message ("… and 1 unit A+ for bed 7"), waiting. */
  queued?: string | undefined;
}

/** "2 units O-", "1 unit A+", "4u O neg": one request's units and group in a message. */
const ONE_REQUEST =
  /\b(\d{1,2})\s*(?:units?|u|bags?|packs?|pints?)\s+(?:of\s+)?(?:prbc\s+|red cells?\s+)?((?:AB|A|B|O)\s*(?:[+\-−]|\s?(?:pos(?:itive)?|neg(?:ative)?)\b|-?ve\b|\+ve\b)?)/gi;

/**
 * Two requests in one message ("2 units O- for bed 4 and 1 unit A+ for bed 7"): the
 * first, and the second as a message of its own, to start once the first is done.
 */
/**
 * A message that is a whole new request: it names a blood group and a unit count itself,
 * and asks for no change ("make it 3 units", "change the group", "instead", "same").
 */
function freshRequest(message: string) {
  const group =
    /\b(?:ab|[abo])\s*(?:[+−-]|pos(?:itive)?\b|neg(?:ative)?\b|plus\b|minus\b|\+?ve\b)/i.test(
      message,
    );
  const units =
    /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen)\s*(?:units?|u|bags?|packs?|pints?|unit)\b/i.test(
      message,
    );
  const change =
    /\b(?:change|changed|make it|make that|instead|update|edit|correct|actually|rather|switch|same|also|keep|undo|cancel|sign)\b/i.test(
      message,
    );
  return group && units && !change;
}

/**
 * Whether a message says yes to "Do you mean tomorrow at 5 PM?": "yes", "haan", "ok",
 * "tomorrow", "kal 5 baje". Read here and not by the model, so a time is never saved on a guess.
 */
function saysYes(message: string) {
  const m = message
    .toLowerCase()
    .replace(/[.,!]+/g, " ")
    .trim();
  if (/\b(?:no|not|nope|don['’]?t|nahi|nahin|nhi|na)\b|नहीं/.test(m)) return false;
  return (
    /^(?:yes|yeah|yep|yup|haan|han|haa|ji haan)(?![a-z])/.test(m) ||
    /^(?:हाँ|हां|जी)/.test(m) ||
    /^(?:(?:ok|okay|sure|correct|right|confirm|confirmed|please|exactly|that's right|thats right|ji|theek|thik|sahi|bilkul|hai|(?:tomorrow|tmrw|kal)(?:\s+(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|baje)?)?)\s*)+$/.test(
      m,
    )
  );
}

function splitRequests(message: string) {
  const found = [...message.matchAll(ONE_REQUEST)]
    .map((m) => ({ units: Number(m[1]), group: normalizeBloodGroup(m[2]) }))
    .filter((r) => r.group.ok && r.units > 0);
  if (found.length < 2) return;
  const [first, second] = found as [
    { units: number; group: { ok: true; group: BloodGroup } },
    { units: number; group: { ok: true; group: BloodGroup } },
  ];
  const urgency = /\b(routine|urgent|emergency)\b/i.exec(message)?.[1]?.toLowerCase();
  const time = timeText(message);
  const text = [
    `${second.units} ${second.units === 1 ? "unit" : "units"} ${formatGroup(second.group.group)}`,
    ...(urgency ? [urgency] : []),
    ...(time ? [time] : []),
  ].join(", ");
  return {
    first: { units: first.units, group: first.group.group, urgency },
    second: text,
    secondUnits: second.units,
  };
}

export interface DraftArgs {
  group?: unknown;
  units?: unknown;
  component?: unknown;
  neededBy?: unknown;
  urgency?: unknown;
  neededByText?: unknown;
  confirm?: unknown;
}

/** A question for the coordinator, as the assistant and the chat show it. */
export interface Ask {
  id: string;
  question: string;
  choices: { id: string; label: string }[];
}

export type DraftOutcome =
  | {
      ok: true;
      saved: true;
      version: number;
      status: "draft";
      request: NonNullable<ReturnType<DeskStore["getSnapshot"]>["request"]>;
      /** The reply, written by code. */
      message: string;
    }
  | { ok: false; saved: false; reason: string; message: string; ask?: Ask; sofar?: string };

export interface ConversationOptions {
  board?: () => Comparison | null;
  desk?: DeskStore;
  now?: () => Date;
  timeZone?: string;
}

const URGENCY_LABEL: Record<Urgency, string> = {
  routine: "Routine",
  urgent: "Urgent",
  emergency: "Emergency",
};

export function createConversation(options: ConversationOptions = {}) {
  const desk = options.desk ?? sharedDesk;
  const now = options.now ?? (() => new Date());
  const timeZone = options.timeZone;
  const store: StoreApi<ConversationState> = createStore<ConversationState>()(() => ({
    pending: null,
    question: null,
    accepted: [],
  }));

  /** The draft the last turn left, to show what this turn changed. */
  let shown: RequestDraft = {};
  /**
   * The coordinator's message this turn, as the assistant got it (patient details already
   * taken out). Code reads the time and urgency from it, not from the model's guess.
   */
  let said = "";

  // A new request on the page ends the old one. Its values are kept only for "same as
  // before"; "New patient?" is not asked: New request, New chat and cancel already said so.
  let lastRequest = desk.store.getState().request;
  /** The request before the current one, for "same as before but O+". */
  let previous: typeof lastRequest = null;
  /** The saved versions of this request before the current one, newest last, for undo. */
  let history: RequestDraft[] = [];
  desk.store.subscribe((state, before) => {
    if (state.request) lastRequest = state.request;
    if (state.status === "empty" && before.status !== "empty") {
      previous = lastRequest;
      shown = {};
      history = [];
      store.setState({
        pending: null,
        question: null,
        accepted: [],
        neededByText: undefined,
      });
    }
  });

  const when = (iso: string) => formatWhen(iso, now(), timeZone);

  /** An example needed-by that hasn't passed: "by 9 PM", or "by 9 AM tomorrow" late at night. */
  const exampleTime = () => {
    const hour = Number(
      new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        hourCycle: "h23",
        ...(timeZone ? { timeZone } : {}),
      }).format(now()),
    );
    if (hour >= 20 || hour < 6) return "by 9 AM tomorrow";
    const at = Math.max(hour + 3, 9);
    return `by ${at > 12 ? at - 12 : at} ${at >= 12 ? "PM" : "AM"}`;
  };

  /** The hour and minute of a time, in the desk's zone. */
  const clockOf = (iso: string) => {
    const p = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(timeZone ? { timeZone } : {}),
    }).formatToParts(new Date(iso));
    const get = (type: string) => Number(p.find((x) => x.type === type)?.value ?? 0);
    return { hour: get("hour"), minute: get("minute") };
  };

  /** Whether a time phrase can mean this instant: "tomorrow", "5 pm", "kal 5 baje". */
  const namesTime = (phrase: string, iso: string) => {
    if (/^(?:tomorrow|tmrw|kal)$/i.test(phrase)) return true;
    const spoken = resolveSpokenTime(phrase, now(), timeZone);
    if (spoken && "at" in spoken) return spoken.at.toISOString() === iso;
    const said = /(\d{1,2})(?::(\d{2}))?/.exec(phrase);
    if (!said || (spoken && (!("day" in spoken) || day(spoken.day.toISOString()) !== day(iso))))
      return false;
    const { hour, minute } = clockOf(iso);
    return Number(said[1]) % 12 === hour % 12 && Number(said[2] ?? 0) === minute;
  };

  /** "So far: A−, 2 units, needed by ?". */
  const sofar = (d: RequestDraft) =>
    "So far: " +
    [
      d.recipient ? formatGroup(d.recipient) : "group ?",
      d.units === undefined ? "units ?" : `${d.units} ${d.units === 1 ? "unit" : "units"}`,
      d.neededBy ? `needed by ${when(d.neededBy)}` : "needed by ?",
      ...(d.urgency ? [URGENCY_LABEL[d.urgency]] : []),
    ].join(", ");

  const unitsText = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

  /** "NGH-7K2Q9D at Northgate, 2 units of O−: waiting for Northgate staff." */
  const holdLine = (h: DeskHold) => {
    const bank = shortBank(h.bankName);
    if (h.lines)
      return h.lines
        .map(
          (l) =>
            `${l.reference} at ${bank}, ${unitsText(l.units)} of ${formatGroup(l.group)}: ${l.status}.`,
        )
        .join(" ");
    const state = {
      pending: `waiting for ${bank} staff`,
      approved: `approved by ${bank}, units reserved`,
      rejected: `rejected by ${bank}${h.reason ? ` (${h.reason.replace(/\.$/, "")})` : ""}`,
      expired: `expired${h.reason ? ` (${h.reason.replace(/\.$/, "")})` : ""}`,
    }[h.status];
    return `${h.reference} at ${bank}, ${unitsText(h.units)} of ${formatGroup(h.group)}: ${state}.`;
  };

  /** The next step once a hold exists. */
  const holdNext = (h: DeskHold, requested: number) => {
    const bank = shortBank(h.bankName);
    switch (h.status) {
      case "pending":
        if (h.lines) return 'Say "check hold status" to check each line with staff.';
        return `Waiting for ${bank} staff to approve hold ${h.reference} (${unitsText(h.units)} of ${formatGroup(h.group)}). Say "check hold status" to ask ${bank} again.`;
      case "approved":
        return h.units >= requested
          ? "Request fulfilled. No further action needed."
          : `Contact another bank for the remaining ${unitsText(requested - h.units)}.`;
      case "rejected":
        return `${bank} rejected hold ${h.reference}: ${h.reason ?? "no reason given."} Start a new request, or contact ${bank} directly.`;
      case "expired":
        return `Hold ${h.reference} expired: ${h.reason ?? "no staff decision in time."} Start a new request.`;
    }
  };

  /**
   * Said when a request with an active hold is cancelled or closed, from the hold's real
   * status: an approved hold already has its units, so only a waiting one can still be
   * rejected or expire, and only a waiting one gets advice to tell the bank.
   */
  const holdNote = (h: DeskHold | null) => {
    if (!h) return "";
    const bank = shortBank(h.bankName);
    if (h.status === "approved")
      return ` Hold ${h.reference} at ${bank} was approved: ${bank} took ${unitsText(h.units)} of ${formatGroup(h.group)} from its stock for this request.`;
    if (h.status === "pending")
      return ` Hold ${h.reference} at ${bank} was still waiting for its staff when last checked, so it stays until they reject it or it expires: tell ${bank} it's no longer needed.`;
    return "";
  };

  /** "Units 2 → 3, Group A− → B+": what a correction changed. */
  const changes = (before: RequestDraft, after: RequestDraft) => {
    const out: string[] = [];
    if (before.recipient && after.recipient && before.recipient !== after.recipient)
      out.push(`Group ${formatGroup(before.recipient)} → ${formatGroup(after.recipient)}`);
    if (before.units !== undefined && after.units !== undefined && before.units !== after.units)
      out.push(`Units ${before.units} → ${after.units}`);
    // Compared as shown: a time that differs only in its seconds didn't change.
    const shownTime = (iso: string) => when(iso).replace(/ \(.*\)$/, "");
    if (
      before.neededBy &&
      after.neededBy &&
      shownTime(before.neededBy) !== shownTime(after.neededBy)
    )
      out.push(`Needed by ${shownTime(before.neededBy)} → ${shownTime(after.neededBy)}`);
    if (before.urgency && after.urgency && before.urgency !== after.urgency)
      out.push(`Urgency ${URGENCY_LABEL[before.urgency]} → ${URGENCY_LABEL[after.urgency]}`);
    return out.length ? `Changed: ${out.join(", ")}. ` : "";
  };

  /** The fields of the request on the desk, as a draft. */
  const fromSaved = (r: {
    recipient: BloodGroup;
    units: number;
    neededBy: string;
    urgency: Urgency;
  }) =>
    ({
      recipient: r.recipient,
      units: r.units,
      neededBy: r.neededBy,
      urgency: r.urgency,
    }) as RequestDraft;

  const askOf = (q: Question): Ask => ({
    id: q.id,
    question: q.question,
    choices: q.choices.map(({ id, label }) => ({ id, label })),
  });

  /** Run the checks on what is understood, then ask or save. */
  const settle = (
    draft: RequestDraft,
    accepted: string[],
    neededByText: string | undefined,
    component: unknown,
    anchor?: string,
    asap?: boolean,
  ): DraftOutcome => {
    const correcting = desk.store.getState().status === "draft";
    // "Tomorrow at 9", "Sunday": the day the words name, for the question about the hour.
    const said = neededByText ? resolveSpokenTime(neededByText, now(), timeZone) : undefined;
    const day = said && "day" in said ? said.day.toISOString() : undefined;
    const tomorrow = said && "at" in said && said.rolled ? said.at.toISOString() : undefined;
    const question = nextQuestion({
      draft,
      accepted,
      neededByText,

      correcting,
      anchor: anchor ?? day,
      day,
      tomorrow,
      ...(asap ? { asap } : {}),
      now: now(),
      timeZone,
    });
    // What changed since the last save: a question in between doesn't hide it.
    // An invalid amount or a passed time isn't kept as "so far", nor shown as a change.
    const invalid = /^(units_over|units_zero|time_past):/.exec(question?.key ?? "")?.[1];
    const kept: RequestDraft = {
      ...draft,
      ...(invalid?.startsWith("units") ? { units: undefined } : {}),
      ...(invalid === "time_past" ? { neededBy: undefined } : {}),
    };
    const changed = changes(shown, kept);
    if (!question || !correcting) shown = { ...draft };
    if (question) {
      store.setState({
        pending: kept,
        question,
        accepted,
        neededByText: invalid === "time_past" ? undefined : neededByText,
      });
      return {
        ok: false,
        saved: false,
        reason: question.question,
        // Nothing is saved while a question is open, so the change is not "Changed" yet.
        message:
          changed.replace(/^Changed: /, "Not saved yet: ") +
          question.question +
          (question.id === "time_past" && draft.recipient && draft.units && !draft.urgency
            ? " Urgency comes next."
            : ""),
        ask: askOf(question),
        sofar: sofar(kept),
      };
    }
    // Nothing differs from the saved draft: no new version, and the reply says so.
    const current = desk.store.getState();
    if (
      current.status === "draft" &&
      current.request &&
      component === undefined &&
      !changes(fromSaved(current.request), draft)
    ) {
      store.setState({ pending: null, question: null, accepted, neededByText: undefined });
      const r = current.request;
      const message = `Nothing changed: draft version ${current.revision} stays as it is (${formatGroup(r.recipient)}, ${unitsText(r.units)} red cells, ${URGENCY_LABEL[r.urgency]}, needed by ${when(r.neededBy)}).`;
      return { ok: false, saved: false, reason: message, message };
    }
    const was =
      current.status === "draft" && current.request ? fromSaved(current.request) : undefined;
    const result = desk.draftRequest({
      group: draft.recipient,
      units: draft.units,
      neededBy: draft.neededBy,
      urgency: draft.urgency,
      ...(component === undefined ? {} : { component }),
    });
    if (!result.ok) {
      // A hard rule refused it, such as more than 10 units: keep what was understood.
      store.setState({ pending: draft, question: null, accepted, neededByText });
      return {
        ok: false,
        saved: false,
        reason: result.reason,
        message: result.reason,
        sofar: sofar(draft),
      };
    }
    store.setState({ pending: null, question: null, accepted, neededByText: undefined });
    if (was) history.push(was);
    const r = result.request;
    return {
      ...result,
      saved: true,
      message: `${changed}Draft saved (version ${result.revision}): ${formatGroup(r.recipient)}, ${r.units} ${r.units === 1 ? "unit" : "units"} red cells, ${URGENCY_LABEL[r.urgency]}, needed by ${when(r.neededBy)}. Review it before sign-off.`,
    };
  };

  const day = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso));
  const clock = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso));

  /**
   * Answers written by code from the desk, for questions with one right answer: the
   * status, the next step, what the assistant can do, and why a bank ranks first. The
   * assistant relays them as they are, so nothing is left out or invented.
   */
  const answersFor = (
    d: ReturnType<DeskStore["getSnapshot"]>,
    requestLine: string,
    network: ReturnType<typeof comparisonStatus>,
  ) => {
    const r = d.request;
    const { question, pending } = store.getState();
    const ranked = d.status === "signed_off" && d.offers.length ? desk.rankOffers() : undefined;
    const top = ranked?.ok ? ranked.ranked[0] : undefined;

    const lines = r && ranked?.ok ? allocation(ranked.ranked, r.recipient, r.units) : [];
    const take = lines.reduce((total, line) => total + line.units, 0);
    let next: string;
    if (question) next = `Answer the open question: ${question.question}`;
    else if (pending) next = `Finish the request. ${sofar(pending)}.`;
    else if (!r)
      next = `Tell me the request: blood group, units, needed-by time and urgency. For example: 2 units O neg ${exampleTime()}, urgent.`;
    else if (d.status === "draft")
      next = `Get draft version ${d.revision} signed off by a doctor. Say "sign it off" or press Sign off.`;
    else if (network) next = network.next;
    else if (!d.offers.length) next = `Ask banks. Needed by ${when(r.neededBy)}.`;
    else if (!top)
      next = "No offer met the request. Check the exclusions on the desk, or start a new request.";
    else {
      const o = top.offer;
      const bank = shortBank(o.bankName);
      const h = d.hold;
      const rest = top.coversAll
        ? ""
        : ` It can supply only ${o.unitsAvailable} of ${unitsText(r.units)}, so look for the rest elsewhere.`;
      if (h) next = holdNext(h, r.units);
      else if (takesHolds(o.bankId) && lines.length > 1)
        next = `Reserve ${quantities(lines)} at ${bank} in one window. Staff approve each line separately.`;
      else if (takesHolds(o.bankId))
        next = `Reserve ${unitsText(take)} of ${formatGroup(o.group)} at ${bank} (ranked first, ${o.travelMinutes} min away): say "reserve ${take} ${take === 1 ? "unit" : "units"} at ${bank}". You confirm in ${bank}'s window, then ${bank} staff approve. Needed by ${when(r.neededBy)}.${rest}`;
      else
        next = `${o.bankName} ranks first, but it can't take holds from this desk; contact ${bank} directly. Needed: ${unitsText(take)} of ${formatGroup(o.group)} (${o.travelMinutes} min away). Needed by ${when(r.neededBy)}.${rest}`;
    }

    // "Will the patient get blood in time?": what the stock covers, never a promise.
    let time: string;
    if (!r) time = "There's no request yet, so there's nothing to time.";
    else if (network) time = `${requestLine}. ${network.why}`;
    else if (d.status !== "signed_off" || !d.offers.length)
      time = `I can't tell yet: ${d.status === "signed_off" ? "Northgate hasn't been asked for stock" : "the request isn't signed off and Northgate hasn't been asked"}. It's needed ${formatFromNow(new Date(r.neededBy), now())} (${when(r.neededBy).replace(/ \(.*\)$/, "")}).`;
    else if (!top) time = "No offer met the request, so nothing covers it yet.";
    else {
      const o = top.offer;
      const left = (new Date(r.neededBy).getTime() - now().getTime()) / 60_000;
      const supply =
        lines.length > 1
          ? `**${o.bankName}'s offer covers ${take} of ${unitsText(r.units)}:** ${quantities(lines)}`
          : top.coversAll
            ? `**${o.bankName}'s stock covers it:** ${unitsText(o.unitsAvailable)} of ${formatGroup(o.group)} for the ${unitsText(r.units)} needed`
            : `**${o.bankName}'s stock covers only part of it:** ${o.unitsAvailable} of the ${r.units} ${r.units === 1 ? "unit" : "units"} needed`;
      const travel =
        left < o.travelMinutes
          ? ` It's ${o.travelMinutes} min away, but it's needed ${formatFromNow(new Date(r.neededBy), now())}, so time is short.`
          : `, ${o.travelMinutes} min away, and it's needed ${formatFromNow(new Date(r.neededBy), now())} (${when(r.neededBy).replace(/ \(.*\)$/, "")}).`;
      const bank = shortBank(o.bankName);
      const h = d.hold;
      const reserved = !h
        ? takesHolds(o.bankId)
          ? ` **Nothing is reserved yet:** say "reserve ${take} ${take === 1 ? "unit" : "units"} at ${bank}".`
          : ` **Nothing is reserved yet:** contact ${bank} directly.`
        : h.status === "pending"
          ? ` **Not reserved yet:** hold ${h.reference} is waiting for ${shortBank(h.bankName)} staff.`
          : h.status === "approved"
            ? ` **Reserved:** ${shortBank(h.bankName)} approved hold ${h.reference}.`
            : ` **Not reserved:** hold ${h.reference} was ${h.status}.`;
      time = `${supply}${travel}${h?.lines ? " " + holdLine(h) : reserved}`;
    }

    let status: string;
    if (!r) status = `**No request yet.**${pending ? ` ${sofar(pending)}.` : ""}`;
    else if (d.status === "draft")
      status = `**Draft version ${d.revision}**, not signed off yet: ${requestLine}.`;
    else {
      status = `**Signed off**${d.signedOffAt ? ` at ${clock(d.signedOffAt)}` : ""}: ${requestLine}.`;
      if (network) {
        if (network.offers) status += "\n\n" + network.offers;
      } else if (!d.offers.length)
        status += "\n\n**Offers:** none yet. Northgate has not been asked.";
      else {
        const banks = [...new Set(d.offers.map((o) => o.bankName))];
        status += `\n\n**Offers:** ${d.offers.length} ${d.offers.length === 1 ? "group" : "groups"} offered by ${banks.join(", ")}.`;
        status += top
          ? ` **Ranked first:** ${top.offer.bankName}, ${unitsText(top.offer.unitsAvailable)} of ${formatGroup(top.offer.group)} available at the time of the offer (${top.exactMatch ? "exact match" : "compatible substitute"}, ${top.coversAll ? "full supply" : "partial supply"}, ${top.stale ? "stock may be out of date" : "fresh stock"}, ${top.offer.travelMinutes} min away).`
          : " No offer met the request.";
      }
      for (const h of d.holds) status += `\n\n**Hold:** ${holdLine(h)}`;
    }
    status += `\n\n**Next:** ${next}`;

    const help = [
      "I run this red cell request desk with you, one step at a time:",
      "1. **Draft.** Tell me the group, units, needed-by time and urgency in your own words. I check every value and ask about anything missing or unusual.",
      "2. **Sign-off.** A doctor confirms the request in a dialog. Group and units are then locked.",
      "3. **Ask banks.** After sign-off, choose Allow once or Always allow until reload for each site. Patient name and record number never leave this page.",
      "4. **Rank.** Code ranks complete single-bank plans before splits. It favours exact units, then compatible groups in donor order, travel time and expiry.",
      "5. **Reserve.** Select a bank and confirm in its window. For a split, confirm each bank separately. Ask me to check hold status.",
      "",
      "You can also ask who can donate to a group, what Northgate has (most, fewest, expiring first, low, total), the status, or why a bank ranks first. Say wait, cancel or start over at any time.",
      "",
      `**Now:** ${next}`,
    ].join("\n");

    let why: string;
    if (!r || d.status !== "signed_off" || !d.offers.length)
      why = `No bank has been ranked yet. ${r && d.status === "signed_off" ? "Ask Northgate for compatible units first." : "A request has to be signed off and Northgate asked first."}`;
    else if (!top) why = "No offer met the request, so no bank ranks first.";
    else {
      const o = top.offer;
      const reasons = top.reasons.map((x) =>
        x.replace(
          /Earliest expiry (\d{4}-\d{2}-\d{2})\./,
          (_, iso: string) => `Earliest expiry ${day(iso)}.`,
        ),
      );
      const second = ranked?.ok ? ranked.ranked[1] : undefined;
      why = [
        `**${o.bankName} ranks first** with ${unitsText(o.unitsAvailable)} of ${formatGroup(o.group)}, decided by code from the ranking rules:`,
        ...reasons.map((x) => `- ${x}`),
        ...(second && top.aboveNext
          ? [
              "",
              `Ahead of ${second.offer.bankName} (${formatGroup(second.offer.group)}): ${top.aboveNext.text}`,
            ]
          : []),
      ].join("\n");
    }
    // "How much time is left?": the time, first.
    const left = r
      ? `Needed ${formatFromNow(new Date(r.neededBy), now())} (${when(r.neededBy).replace(/ \(.*\)$/, "")}).`
      : pending?.neededBy
        ? `Needed ${formatFromNow(new Date(pending.neededBy), now())} (${when(pending.neededBy).replace(/ \(.*\)$/, "")}), but nothing is saved yet.`
        : "There's no request yet, so there's no deadline.";
    return { status, next: `**Next:** ${next}`, help, why: network?.why ?? why, time, left };
  };

  return {
    store,

    /** Merge the assistant's fields into what is understood, then ask or save. */
    draft(args: DraftArgs, second = false): DraftOutcome {
      const deskState = desk.store.getState();
      const state = store.getState();
      const saved = deskState.request;
      const repeat = !saved && previous && /^same as before\b/i.test(said.trim());
      if (repeat && previous) {
        args = {
          group: /\bbut\b/i.test(said) && args.group ? args.group : previous.recipient,
          units: previous.units,
          urgency: previous.urgency,
        };
      }
      const locked = deskState.status === "signed_off";
      // The signed-off request stays on the desk across reloads. A message that is a
      // whole new request (its own group and unit count, no change words) starts a new
      // request instead of asking to change the locked one.
      if (locked && saved && !second && said && !state.question && freshRequest(said)) {
        const closed = `${formatGroup(saved.recipient)}, ${unitsText(saved.units)}`;
        const note = deskState.holds.map(holdNote).join("");
        desk.newRequest();
        store.setState({ pending: null, question: null, accepted: [], neededByText: undefined });
        shown = {};
        const out = this.draft(args, second);
        return {
          ...out,
          message: `New request started. The signed-off request (${closed}) is closed.${note} ${out.message}`,
        };
      }
      const draft: RequestDraft =
        state.pending && !locked ? { ...state.pending } : saved ? fromSaved(saved) : {};
      if (repeat) delete draft.neededBy;
      if (!state.pending || locked) shown = { ...draft };
      // Only a saved draft's time keeps its day; an answer to an open question does not.
      const prior = saved && !locked && !state.pending ? saved.neededBy : undefined;

      // Two requests in one message: draft the first, keep the second waiting.
      const split = !second && said && !saved && !state.pending ? splitRequests(said) : undefined;
      if (split) {
        args = {
          ...args,
          group: split.first.group,
          units: split.first.units,
          ...(split.first.urgency ? { urgency: split.first.urgency } : {}),
        };
        if (split.secondUnits > MAX_UNITS) {
          const out = this.draft(args, true);
          return {
            ...out,
            message: `There are two requests. The second exceeds the ${MAX_UNITS}-unit limit and was not queued.\n\n${out.message}`,
          };
        }
        store.setState({ queued: split.second });
        const out = this.draft(args, true);
        const lead = `There are two requests in that message. Drafting the first now (${formatGroup(split.first.group)}, ${unitsText(split.first.units)}). The second (${split.second}) waits: start it with the button once this one is signed off.`;
        return { ...out, message: `${lead}\n\n${out.message}` };
      }

      // A model can echo old fields even after a reset. Only accept evidence
      // from the current message when starting a request.
      if (said && !saved && !state.pending && !second && !(/\bsame\b/i.test(said) && previous)) {
        args = { ...args };
        if (
          !/\b(?:ab|[abo])\s*(?:[+−-]|pos|neg|plus|minus)|\b(?:ab|[bo])\b|\b(?:group|type) a\b|\bA\s+\d+\s*units?/i.test(
            said,
          )
        )
          delete args.group;
      }
      // The model proposes, this message decides: an amount or a time it doesn't support is
      // not taken, and what it says is taken as written, 0 and 500 included. Nothing is
      // cut to fit, and no earlier turn's number stands in for an invalid one.
      const heard = readable(said);
      const like = /\bsame\b/i.test(said) && !!previous;
      const bareNumber = /^\W*\d{1,2}(?:[:.]\d{2})?\W*$/.test(heard);
      const answersTime = bareNumber && /^(?:missing_time|time_)/.test(state.question?.id ?? "");
      if (heard && !second) {
        args = { ...args };
        // Digits the model points at as the time ("9" in "make it 9") aren't an amount too.
        const time = typeof args.neededByText === "string" ? args.neededByText.trim() : "";
        const count = answersTime
          ? undefined
          : spokenUnits(!timeText(heard) && /\d/.test(time) ? heard.replace(time, " ; ") : heard);
        const proposed = args.units;
        delete args.units;
        if (count && "units" in count) args.units = count.units;
        else if (count && "unclear" in count) {
          if (count.unclear.includes(proposed as number)) args.units = proposed;
          else delete draft.units;
        } else if (count && proposed !== undefined) {
          if (count.relative || count.numbers.includes(proposed as number)) args.units = proposed;
          else if (count.numbers.length === 1) args.units = count.numbers[0];
        }
        if (!count && (repeat || like)) args.units = proposed;
      }
      if (typeof args.units === "number" && Number.isInteger(args.units) && args.units >= 0)
        draft.units = args.units;
      // An urgency the coordinator didn't give is not filled from an earlier request: the
      // model may carry one over from the chat, so only a message that names one sets it.
      // Emergency needs the word, or "needed now": "jaldi" or "quickly" alone keeps the value.
      const sameAsBefore = !!said && /\bsame\b/i.test(said);
      if (
        typeof args.urgency === "string" &&
        (URGENCIES as readonly string[]).includes(args.urgency) &&
        (!said || namesUrgency(said) || sameAsBefore) &&
        (args.urgency !== "emergency" || !said || sameAsBefore || namesEmergency(said))
      ) {
        draft.urgency = args.urgency as Urgency;
      }
      let neededByText = state.neededByText;
      let asap = false;
      /** "5 PM" said after 17:00 with no day: the time as said, to ask about. */
      let passed = "";
      let anchor: string | undefined;
      const modelText =
        typeof args.neededByText === "string" ? args.neededByText.trim().slice(0, 60) : "";
      // "Same as before, by 5 PM" still gives its own time.
      if (heard && ((!like && !repeat) || timeText(heard))) {
        // The time as typed, read by code against the desk's clock: "6 AM today" stays
        // today and "yesterday 5 pm" stays yesterday, to be refused. The model may point at
        // the words ("9" in "change the time to 9"), never at a date.
        let phrase =
          timeText(heard) ??
          (answersTime
            ? heard.replace(/[^\d:.]/g, "")
            : /\d/.test(modelText) && heard.toLowerCase().includes(modelText.toLowerCase())
              ? modelText
              : undefined);
        // "Tomorrow", then "9 am": the day already given still counts.
        const open = state.question?.id === "missing_time" ? state.neededByText : undefined;
        if (phrase && open && !namesDay(phrase)) {
          const known = resolveSpokenTime(open, now(), timeZone);
          if (known && "day" in known) phrase = `${open} ${phrase}`;
        }
        // The answer to "Do you mean tomorrow at 5 PM?". "No" drops the time and asks again.
        if (state.question?.id === "time_tomorrow") {
          const offered = state.question.choices[0]?.patch?.neededBy;
          if (offered && saysYes(heard) && (!phrase || namesTime(phrase, offered))) {
            draft.neededBy = offered;
            neededByText = undefined;
            phrase = undefined;
          } else if (!phrase && /^\W*(?:no|nope|nahi|nahin|nhi)\b/i.test(heard))
            neededByText = undefined;
        }
        if (phrase) {
          const spoken = resolveSpokenTime(phrase, now(), timeZone, prior);
          const hour = ambiguousHour(phrase);
          neededByText = phrase;
          if (spoken && "at" in spoken && spoken.rolled) {
            // Not taken as tomorrow's: settle() asks, and only a yes saves it.
            delete draft.neededBy;
            passed = phrase;
          } else if (spoken && "at" in spoken) {
            draft.neededBy = spoken.at.toISOString();
          } else if (spoken && "now" in spoken) {
            // "stat", "ASAP", "now": Emergency, with a short window to choose. Never "already
            // passed".
            delete draft.neededBy;
            draft.urgency = "emergency";
            neededByText = undefined;
            asap = true;
          } else if (hour) {
            // "at 9": morning or evening is asked, on the day said or the request's own. A
            // time alone keeps the request's day. Until then, the first of the two to come.
            const day = spoken ? spoken.day : prior ? new Date(prior) : undefined;
            anchor = day?.toISOString();
            const options = [hour.hour % 12, (hour.hour % 12) + 12].map((h) =>
              atLocalTime(day ?? now(), h, hour.minute, timeZone),
            );
            const next = options.find((t) => t.getTime() > now().getTime());
            draft.neededBy = (
              next ?? (day ? options[1]! : new Date(options[0]!.getTime() + 24 * 3_600_000))
            ).toISOString();
          } else if (spoken && draft.neededBy) {
            // "Make it Sunday": the day moves, the time of day stays. Shown as a change.
            const t = clockOf(draft.neededBy);
            draft.neededBy = atLocalTime(spoken.day, t.hour, t.minute, timeZone).toISOString();
          } else delete draft.neededBy;
        }
      } else if (typeof args.neededBy === "string" && !Number.isNaN(Date.parse(args.neededBy))) {
        draft.neededBy = new Date(args.neededBy).toISOString();
        neededByText = modelText || undefined;
        if (prior && modelText && !namesDay(modelText)) {
          // A time alone keeps the request's day.
          anchor = prior;
          const t = clockOf(draft.neededBy);
          draft.neededBy = atLocalTime(new Date(prior), t.hour, t.minute, timeZone).toISOString();
        }
      }

      if (
        !locked &&
        draft.units !== undefined &&
        draft.units > MAX_UNITS &&
        !normalizeBloodGroup(args.group).ok
      )
        return settle(draft, [], undefined, args.component);
      if (!second && /\bab\b(?!\s*(?:[+−-]|positive|negative|pos\b|neg\b|plus|minus))/i.test(said))
        args = { ...args, group: "AB" };
      // A rare group in the message ("Bombay group patient") is refused even when the
      // model sends no group: blood-rules never maps it to a standard group.
      const rare = /\b(?:para-?)?bombay\b|\bOh (?:group|phenotype|blood)\b|\bhh phenotype\b/i.exec(
        said,
      );
      if (rare && (args.group === undefined || args.group === ""))
        args = { ...args, group: rare[0] };
      if (args.group !== undefined && args.group !== "") {
        const group = normalizeBloodGroup(args.group);
        if (!group.ok && group.code === "rare") {
          // Out of scope: refused outright, with nothing kept to ask about.
          store.setState({ pending: null, question: null, neededByText: undefined });
          shown = {};
          const message = `${group.reason} ${group.question} Nothing was saved.`;
          return { ok: false, saved: false, reason: message, message };
        }
        if (!group.ok) {
          // "AB" with no Rh sign: the two groups it can be, as answers.
          const abo =
            group.code === "missing_rh"
              ? /^\s*(?:(?:blood )?(?:group|type)\s*:?\s*)?(ab|a|b|o)\b/i
                  .exec(String(args.group))?.[1]
                  ?.toUpperCase()
              : undefined;
          const rh: Choice[] = abo
            ? (["+", "-"] as const).map((sign) => {
                const g = `${abo}${sign}` as BloodGroup;
                return {
                  id: sign === "+" ? "rh_positive" : "rh_negative",
                  label: formatGroup(g),
                  patch: { recipient: g },
                };
              })
            : [];
          const question: Question = {
            id: "missing_group",
            key: "missing_group",
            question: `${group.reason} ${group.question}`,
            choices: [...rh, { id: "type_group", label: "Type the group", type: group.question }],
          };
          store.setState({ pending: draft, question, neededByText });
          return {
            ok: false,
            saved: false,
            reason: question.question,
            message: question.question,
            ask: askOf(question),
            sofar: sofar(draft),
          };
        }
        draft.recipient = group.group;
      }
      if (
        locked &&
        state.question?.id === "locked" &&
        Array.isArray(args.confirm) &&
        args.confirm.includes("locked")
      ) {
        return this.choose("new_with_changes");
      }
      if (locked && saved) {
        // Signed off: nothing changes. Offer a new request that carries the changes.
        // A passed time with no day is asked about once the new request starts.
        const changed =
          changes(fromSaved(saved), draft) || (passed && `Changed: Needed by ${passed}. `);
        const reason = `The request is signed off and locked, so it can't be changed${changed ? ` (asked: ${changed.replace(/^Changed: |\. $/g, "")})` : ""}.`;
        if (!changed) return { ok: false, saved: false, reason, message: reason };
        // A new request is offered only with values one request can have.
        if (draft.units !== undefined && (draft.units < 1 || draft.units > MAX_UNITS)) {
          const message = `${reason} ${draft.units} units is ${draft.units < 1 ? "not an amount to request" : "more than one request can hold"} (1 to ${MAX_UNITS}), so no new request was started.`;
          return { ok: false, saved: false, reason: message, message };
        }
        const differentGroup = draft.recipient !== saved.recipient;
        const question: Question = {
          id: "locked",
          key: "locked",
          question: `${reason} ${differentGroup ? "New patient?" : "Start a new request with these changes?"}`,
          choices: [
            {
              id: "new_with_changes",
              label: "Start a new request with these changes",
              patch: Object.fromEntries(
                Object.entries(draft).filter(([, v]) => v !== undefined),
              ) as ChoicePatch,
            },
            { id: "keep_signed", label: "Keep the signed-off request" },
          ],
        };
        store.setState({ pending: null, question, neededByText });
        return {
          ok: false,
          saved: false,
          reason,
          message: question.question,
          ask: askOf(question),
        };
      }
      // A typed "yes" to the open question: the assistant passes its id back.
      const accepted = [...state.accepted];
      if (
        Array.isArray(args.confirm) &&
        state.question &&
        args.confirm.includes(state.question.id)
      ) {
        accepted.push(state.question.key);
      }
      return settle(draft, accepted, neededByText, args.component, anchor, asap);
    },

    /** The coordinator clicked a choice: apply it in code, then ask or save. */
    choose(
      choiceId: string,
    ): DraftOutcome | { ok: false; saved: false; typed: true; reason: string; message: string } {
      const state = store.getState();
      const choice: Choice | undefined = state.question?.choices.find((c) => c.id === choiceId);
      if (!state.question || !choice) {
        const reason = "That question has already been answered.";
        return { ok: false, saved: false, reason, message: reason };
      }
      if (state.question.id === "cancel_request") {
        store.setState({ question: null, pending: null });
        if (choice.id !== "confirm_cancel") {
          const message = "Kept the signed-off request. Nothing changed.";
          return { ok: false, saved: false, reason: message, message };
        }
        const heldBefore = desk.store.getState().holds;
        const cancelled = desk.cancelRequest();
        if (!cancelled.ok)
          return { ok: false, saved: false, reason: cancelled.reason, message: cancelled.reason };
        shown = {};
        store.setState({ accepted: [], neededByText: undefined });
        previous = null;
        const c = cancelled.request;
        const message = `Cancelled the signed-off request (${formatGroup(c.recipient)}, ${unitsText(c.units)}). Nothing more will be sent to Northgate.${heldBefore.map(holdNote).join("")} Tell me the new request when you're ready.`;
        return { ok: false, saved: false, reason: message, message };
      }
      if (state.question.id === "locked") {
        if (choice.id !== "new_with_changes" || !choice.patch) {
          store.setState({ question: null, pending: null });
          const message = "Kept the signed-off request as it is. Nothing changed.";
          return { ok: false, saved: false, reason: message, message };
        }
        // A new request, with the old one's values and the asked changes.
        // The coordinator asked for the change, so a new group is not asked about again.
        const carry = { ...choice.patch };
        const from = desk.store.getState().request?.recipient;
        desk.newRequest();
        shown = {};
        return settle(
          carry,
          [`group_changed:${from}:${carry.recipient}`],
          state.neededByText,
          undefined,
        );
      }
      if (choice.type) {
        // Nothing to apply: the coordinator types the value next.
        return { ok: false, saved: false, typed: true, reason: choice.type, message: choice.type };
      }
      const base: RequestDraft = state.pending ?? {};
      const next = applyChoice(base, state.accepted, choice);
      // A clicked answer for a request not saved yet is not a change to report.
      if (desk.store.getState().status !== "draft") shown = { ...next.draft };
      return settle(
        next.draft,
        next.accepted,
        choice.patch?.neededBy ? undefined : state.neededByText,
        undefined,
      );
    },

    /**
     * Wait, cancel or start over, decided in code. The reply says what was and wasn't
     * done. Nothing here contacts anyone or signs anything.
     */
    stop(
      mode: unknown,
    ):
      | { ok: true; mode: string; message: string; ask?: Ask }
      | { ok: false; reason: string; message: string } {
      const d = desk.store.getState();
      const { pending, question } = store.getState();
      const r = d.request;
      const what = r ? `${formatGroup(r.recipient)}, ${unitsText(r.units)}` : "";
      const sent = d.offers.length
        ? "Northgate was already asked."
        : "Nothing was sent to Northgate.";
      const kept =
        d.status === "signed_off"
          ? `The signed-off request (${what}) stays as it is.`
          : d.status === "draft"
            ? `Draft version ${d.revision} (${what}) stays saved, not signed off.`
            : "Nothing was saved.";
      if (mode === "wait") {
        const message = `Paused. ${kept} ${sent} Say when to go on.`;
        return { ok: true, mode, message };
      }
      if (mode === "undo") {
        // Undo reverts the last saved change; it never cancels the request.
        if (pending || question) {
          store.setState({ pending: null, question: null, neededByText: undefined });
          shown = {};
          const message = `Dropped the change that wasn't saved. ${kept}`;
          return { ok: true, mode, message };
        }
        if (d.status === "signed_off") {
          const message = `The request is signed off, so its changes can't be undone. ${kept} Say "cancel the request" to cancel it.`;
          return { ok: true, mode, message };
        }
        if (d.status === "empty" || !r)
          return { ok: true, mode, message: "There's nothing to undo." };
        const back = history.at(-1);
        if (!back) {
          const message = `Nothing to undo: draft version ${d.revision} (${what}) is this request's first version. Say "cancel the request" to cancel it.`;
          return { ok: true, mode, message };
        }
        const restored = desk.draftRequest({
          group: back.recipient,
          units: back.units,
          neededBy: back.neededBy,
          urgency: back.urgency,
        });
        if (!restored.ok) return { ok: false, reason: restored.reason, message: restored.reason };
        history.pop();
        shown = { ...back };
        const undone = changes(fromSaved(r), back)
          .replace(/^Changed: /, "")
          .replace(/\. $/, "");
        const b = restored.request;
        const message = `Undid the last change (${undone}). Draft saved (version ${restored.revision}): ${formatGroup(b.recipient)}, ${unitsText(b.units)} red cells, ${URGENCY_LABEL[b.urgency]}, needed by ${when(b.neededBy)}.`;
        return { ok: true, mode, message };
      }
      if (mode === "cancel") {
        // An open question or unsaved changes are cancelled first; the request stays.
        if ((pending || question) && d.status !== "empty") {
          store.setState({ pending: null, question: null, neededByText: undefined });
          shown = {};
          const message = `Stopped. The unsaved changes were dropped. ${kept} Say "cancel the request" to cancel the request itself.`;
          return { ok: true, mode, message };
        }
        if (d.status === "empty") {
          store.setState({ pending: null, question: null, neededByText: undefined });
          shown = {};
          const message = pending
            ? "Stopped. Nothing was saved. Nothing was sent to Northgate."
            : "There's no request to cancel.";
          return { ok: true, mode, message };
        }
        if (d.status === "draft") {
          const draftNo = d.revision;
          const cancelled = desk.cancelRequest();
          if (!cancelled.ok)
            return { ok: false, reason: cancelled.reason, message: cancelled.reason };
          store.setState({
            pending: null,
            question: null,
            accepted: [],
            neededByText: undefined,
          });
          shown = {};
          previous = null;
          const message = `Cancelled draft version ${draftNo} (${what}). It was never signed off, and nothing was sent to Northgate.`;
          return { ok: true, mode, message };
        }
        // Signed off: a doctor approved it, so cancelling is confirmed first.
        const ask: Question = {
          id: "cancel_request",
          key: "cancel_request",
          question: `Cancel the signed-off request (${what}, needed by ${when(r!.neededBy)})? ${d.offers.length ? "Northgate was already asked; nothing more will be sent." : "Nothing has been sent to Northgate."}${d.holds.map(holdNote).join("")}`,
          choices: [
            { id: "confirm_cancel", label: "Cancel the request" },
            { id: "keep_request", label: "Keep it" },
          ],
        };
        store.setState({ pending: null, question: ask, neededByText: undefined });
        return { ok: true, mode, message: ask.question, ask: askOf(ask) };
      }
      if (mode === "start_over") {
        const cleared =
          d.status === "signed_off"
            ? `Closed the signed-off request (${what}).`
            : d.status === "draft"
              ? `Cleared draft version ${d.revision} (${what}); it was not signed off.`
              : pending
                ? "Cleared what was typed so far; nothing had been saved."
                : "";
        if (d.status !== "empty") desk.newRequest();
        // They said this is a new request, so its group is not asked about again.
        store.setState({
          pending: null,
          question: null,
          accepted: [],
          neededByText: undefined,
        });
        shown = {};
        // Nothing on the desk: just invite the request, with an example.
        const message =
          d.status === "empty" && !pending
            ? `Ready for a new request. Tell me the blood group, units, needed-by time and urgency, for example: 2 units O neg ${exampleTime()}, urgent.`
            : `Started over. ${cleared} ${sent}${d.holds.map(holdNote).join("")} Tell me the new request.`;
        return { ok: true, mode, message };
      }
      const reason = "Say wait, cancel or start over.";
      return { ok: false, reason, message: reason };
    },

    /** The coordinator's message for this turn; empty between turns. */
    heard(text: string) {
      said = text;
    },

    /**
     * New request or New chat: forget everything not saved on the desk, so no value from
     * an earlier or abandoned request is used again. New chat also forgets the previous
     * request.
     */
    clear(options: { chat?: boolean } = {}) {
      shown = {};
      said = "";
      history = [];
      if (options.chat) previous = null;
      store.setState({
        pending: null,
        question: null,
        accepted: [],
        neededByText: undefined,
        ...(options.chat ? { chatReset: (store.getState().chatReset ?? 0) + 1 } : {}),
        queued: undefined,
      });
    },

    /**
     * Start the request that waited from a two-request message: the current one is closed
     * on the desk, and the waiting one is returned, to send as the coordinator's message.
     */
    startQueued(): string | undefined {
      const text = store.getState().queued;
      if (!text) return;
      if (desk.store.getState().status !== "empty") desk.newRequest();
      this.clear();
      store.setState({ queued: undefined });
      return text;
    },

    /** Forget everything, including the previous group: the guided demo starts clean. */
    reset() {
      previous = null;
      store.setState({
        pending: null,
        question: null,
        accepted: [],
        neededByText: undefined,
      });
    },

    /** What the assistant reads with the desk state. */
    view() {
      const { pending, question } = store.getState();
      return {
        ...(question ? { question: askOf(question) } : {}),
        ...(pending ? { sofar: sofar(pending) } : {}),
      };
    },

    sofar,

    /** The one line before a sign-off dialog, written by code from the saved request. */
    readBack(r: { recipient: BloodGroup; units: number; urgency: Urgency; neededBy: string }) {
      return `Signing off: ${formatGroup(r.recipient)}, ${r.units} ${r.units === 1 ? "unit" : "units"} red cells, ${URGENCY_LABEL[r.urgency]}, needed by ${when(r.neededBy)}. Patient details stay on this page.`;
    },

    /**
     * The desk in words, written by code, for follow-up questions: status, how long until
     * it's needed, the previous request, and the ranking with its real reasons.
     */
    brief() {
      const d = desk.store.getState();
      const r = d.request;
      const line = (x: NonNullable<typeof r>) =>
        `${formatGroup(x.recipient)}, ${unitsText(x.units)} red cells, ${URGENCY_LABEL[x.urgency]}, needed by ${when(x.neededBy)}`;
      const { pending } = store.getState();
      let summary: string;
      if (!r) summary = "No request yet." + (pending ? ` ${sofar(pending)}.` : "");
      else if (d.status === "draft")
        summary = `Draft version ${d.revision}: ${line(r)}. Not signed off yet.`;
      else summary = `Signed off: ${line(r)}.`;
      const network = comparisonStatus(
        d,
        options.board?.() ?? null,
        chatActivity.getState().hinglish,
        now(),
      );
      let ranking: unknown;
      if (d.status === "signed_off" && r) {
        if (network) summary += " " + network.next;
        else if (!d.offers.length) summary += " Northgate has not been asked yet.";
        else {
          const ranked = desk.rankOffers();
          if (ranked.ok) {
            const top = ranked.ranked[0];
            summary += top
              ? ` ${d.offers.length} ${d.offers.length === 1 ? "offer" : "offers"} recorded; ranked first: ${top.offer.bankName} (${formatGroup(top.offer.group)}, ${unitsText(top.offer.unitsAvailable)}).`
              : " No offer met the request.";
            if (d.hold) summary += ` Hold ${holdLine(d.hold)}`;
            ranking = {
              ranked: ranked.ranked.map((x) => ({
                place: x.rank,
                bank: x.offer.bankName,
                group: formatGroup(x.offer.group),
                units: x.offer.unitsAvailable,
                reasons: x.reasons,
                ...(x.aboveNext ? { aboveNext: x.aboveNext.text } : {}),
              })),
              excluded: ranked.excluded.map((x) => ({
                bank: x.offer.bankName,
                group: formatGroup(x.offer.group),
                reason: x.reason,
              })),
            };
          }
        }
      }
      const answers = answersFor(d, r ? line(r) : "", network);
      return {
        summary,
        ...(r ? { neededIn: formatFromNow(new Date(r.neededBy), now()) } : {}),
        ...(previous && /\bsame\b/i.test(said)
          ? {
              previous: {
                group: previous.recipient,
                units: previous.units,
                urgency: previous.urgency,
              },
            }
          : {}),
        ...(ranking ? { ranking } : {}),
        answers,
      };
    },

    /**
     * 1 to 3 next steps for the chips, from the desk's state: never one the desk would
     * refuse now. A chip sends its text as an ordinary message.
     */
    nextSteps(): string[] {
      const d = desk.store.getState();
      const { question, pending } = store.getState();
      if (question) return [];
      if (pending) return ["Start over"];
      if (d.status === "empty")
        return previous
          ? ["Same as before", `Who can donate to ${formatGroup(previous.recipient)}?`]
          : ["Who can donate to O−?", "What can you help with?"];
      if (d.status === "draft") return ["Sign off", "Change something"];
      // An approved hold is final: nothing more to check. Reserve stays hidden either way.
      if (d.hold?.status === "approved") return ["What's the status?", "Start a new request"];
      if (d.hold) return ["Check hold status", "What's the status?", "Start a new request"];
      if (!d.offers.length) return ["Ask banks", "What does Northgate have?", "What's the status?"];
      const ranked = desk.rankOffers();
      const top = ranked.ok ? ranked.ranked[0] : undefined;
      if (!desk.inDemo() && top && takesHolds(top.offer.bankId) && d.request) {
        const lines = ranked.ok
          ? allocation(ranked.ranked, d.request.recipient, d.request.units)
          : [];
        const take = lines.reduce((n, l) => n + l.units, 0);
        return [
          `Reserve ${take} ${take === 1 ? "unit" : "units"} at ${shortBank(top.offer.bankName)}`,
          "Why this bank?",
          "Start a new request",
        ];
      }
      return ["Why this bank?", "What does Northgate have?", "Start a new request"];
    },

    /** A time in the chat's one format: "Sun 20 Dec, 21:04 (in 47 h)". */
    when,
  };
}

export type Conversation = ReturnType<typeof createConversation>;

/** The page's one conversation, beside the page's one desk. */
export const conversation = createConversation({ board: () => comparison.board.getState().value });
