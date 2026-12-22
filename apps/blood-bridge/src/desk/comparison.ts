import {
  breakUntil,
  DEMO_NOTE,
  chatActivity,
  type BankPeer,
  type BeginSearch,
} from "@bb/agent-kit";
import {
  donorsFor,
  formatGroup,
  holdable,
  rankBanks,
  quantities,
  type Offer,
  type BankRanking,
} from "@bb/blood-rules";
import { IsoDateTimeSchema, StockRowSchema, type BankSite, type DeskRequest } from "@bb/schemas";
import { createStore } from "zustand/vanilla";
import { z } from "zod";
import { BANKS, networkUrlOf, originOf } from "../sites.js";
import {
  desk,
  holdActive,
  remainingUnits,
  reservationLabel,
  type DeskState,
  type DeskStore,
} from "./store.js";

const rowSchema = StockRowSchema.omit({ unitIds: true });
const stockSchema = z.strictObject({
  ok: z.literal(true),
  stockVersion: z.int().positive(),
  readAt: IsoDateTimeSchema,
  lastStaffUpdate: IsoDateTimeSchema.nullable(),
  bank: z.strictObject({
    id: z.string(),
    name: z.string(),
    address: z.string(),
    page: z.string(),
    travelMinutes: z.number(),
  }),
  rows: z.array(rowSchema).length(8),
});
type Row = z.infer<typeof rowSchema>;
type Response =
  | { status: "waiting" }
  | { status: "error"; error: string }
  | { status: "answered"; rows: Row[]; reply: string };
export interface Comparison {
  startedAt: number;
  request: DeskRequest;
  reference: string;
  responses: Record<string, Response>;
  limited: boolean;
  remaining: number;
  used: string[];
}
export function comparisonRank(state: Comparison, now: Date) {
  const offers: Offer[] = [];
  for (const bank of BANKS) {
    const report = state.responses[bank.id];
    if (!state.remaining || state.used.includes(bank.id) || report?.status !== "answered") continue;
    for (const row of report.rows) {
      if (!row.units || !row.earliestExpiry) continue;
      offers.push({
        bankId: bank.id,
        bankName: bank.name,
        group: row.group,
        travelMinutes: bank.travelMinutes,
        unitsAvailable: row.units,
        earliestExpiry: row.earliestExpiry,
        updatedAt: row.updatedAt,
      });
    }
  }
  return rankBanks(
    { ...state.request, units: state.remaining || state.request.units },
    offers,
    now,
  );
}
const short = (id: string) => BANKS.find((bank) => bank.id === id)!.shortName;
export function recommendation(rank: BankRanking, mixed: boolean, state: Comparison) {
  if (!state.remaining)
    return mixed
      ? "Saari units hold par hain ya approve ho gayi hain."
      : "All requested units are pending or approved.";
  if (!Object.values(state.responses).some((r) => r.status === "answered"))
    return mixed ? "Kisi bank se stock confirm nahi hua." : "No verified stock replies.";
  const pick = rank.recommendation;
  if (!pick) {
    // Stock is short everywhere: say what can be held now and what is still missing.
    const legs = holdable(rank);
    const n = rank.uncovered;
    const still = mixed
      ? `${n} ${n === 1 ? "unit" : "units"} abhi bhi chahiye.`
      : `${n} ${n === 1 ? "unit" : "units"} still needed.`;
    if (!legs.length)
      return `${still} ${mixed ? "Stock dobara check kijiye, ya bank se seedha baat kijiye." : "Check stock again, or contact a bank directly."}`;
    const have = legs.map((l) => `${short(l.bankId)} ${quantities(l.lines)}`).join(", ");
    return mixed
      ? `Poora stock kahin nahi hai. Abhi hold ho sakta hai: ${have}. ${still}`
      : `Not enough stock for the whole request. Available to hold now: ${have}. ${still}`;
  }
  const first = pick.legs[0]!;
  if (pick.kind === "split")
    return (
      (mixed ? "Alag banks se lijiye" : "Split across banks") +
      " · " +
      pick.legs.map((l) => short(l.bankId) + " " + quantities(l.lines)).join(", ") +
      "."
    );
  const name = short(first.bankId);
  const amount = quantities(first.lines);
  const all = first.units === first.exactUnits && first.units > 1;
  return mixed
    ? `${name} ${first.travelMinutes} min door hai. ${all ? "Saare " : ""}${amount} mil sakte hain.`
    : `${name} is ${first.travelMinutes} min away and ${all ? "has all" : "can supply"} ${amount}${all ? " units" : ""}.`;
}
/**
 * Why a bank that answered has no Reserve button on its card, following the rule the
 * buttons follow. While one bank can cover the request, only banks that cover it in full
 * offer a hold. For a split, only the banks in it do. A partial hold is offered when all
 * banks together are short, and then every bank with usable stock has a button.
 */
export function noReserveReason(
  bankId: string,
  state: Comparison,
  rank: BankRanking,
  mixed: boolean,
  blocked: { demo?: boolean; unresolved?: boolean } = {},
) {
  if (blocked.demo)
    return mixed
      ? "Guided demo hold se pehle ruk jaata hai."
      : "The guided demo stops before a hold.";
  if (state.limited)
    return mixed
      ? "Stock check poora nahi hua, isliye hold nahi ho sakta."
      : "The stock check didn't finish, so no hold is offered.";
  const need = state.remaining;
  if (!need)
    return mixed ? "Is request ko aur units nahi chahiye." : "This request needs no more units.";
  if (blocked.unresolved)
    return mixed
      ? "Pehle khule hue hold ka status check kijiye."
      : "Settle the open hold before reserving again.";
  const reply = state.responses[bankId];
  if (reply?.status !== "answered" || !reply.rows.some((row) => row.units))
    return mixed ? "Koi compatible unit nahi hai." : "No compatible units.";
  const have = rank.ranked
    .find((b) => b.bankId === bankId)
    ?.rows.reduce((sum, row) => sum + row.offer.unitsAvailable, 0);
  if (!have)
    return mixed
      ? "Units zaroorat ke samay se pehle expire ho jaayengi."
      : "Its units expire before they are needed.";
  const partly = need < state.request.units;
  const has = mixed
    ? `${partly ? "Bachi hui " : ""}${need} mein se ${have} units hain.`
    : `Has ${have} of ${partly ? `the ${need} still needed` : need}.`;
  const all = need === 2 ? "both" : `all ${need}`;
  const pick = rank.recommendation;
  if (pick?.kind === "split")
    return `${has} ${mixed ? `Split iske bina poore ${need} deta hai.` : `The split covers ${all} without it.`}`;
  if (!pick) return has;
  const name = short(pick.legs[0]!.bankId);
  return `${has} ${
    mixed
      ? `${name} poore ${need} de sakta hai, isliye yahan partial hold nahi hai.`
      : `${name} can cover ${all}, so a partial hold isn't offered here.`
  }`;
}
/**
 * A bank that didn't reply, in plain words for its card and the chat. The technical
 * reason (status code, URL, runtime error) goes to Activity only: see diagnose().
 */
export function failure(bank: BankSite, reason: string, mixed: boolean) {
  if (/declined to contact/i.test(reason))
    return mixed
      ? `Aapne ${bank.shortName} se sampark mana kiya, isliye poocha nahi gaya.`
      : `You declined contacting ${bank.shortName}, so it wasn't asked.`;
  return mixed
    ? `${bank.shortName} abhi jawab nahi de raha.`
    : `${bank.shortName} isn't answering right now.`;
}

/** The technical reason for Activity, verbatim, one line per bank. */
export function diagnose(bank: BankSite, reason: string) {
  const line = `${bank.name}: ${reason}`;
  const { diagnostic } = chatActivity.getState();
  const lines = (diagnostic ?? "").split("\n").filter((l) => l && !l.startsWith(`${bank.name}: `));
  chatActivity.setState({ diagnostic: [...lines, line].join("\n") });
}
export function summary(state: Comparison, mixed: boolean, now = new Date()) {
  const rank = comparisonRank(state, now);
  const lines = [recommendation(rank, mixed, state)];
  for (const bank of BANKS) {
    const response = state.responses[bank.id];
    if (response?.status === "error") lines.push(failure(bank, response.error, mixed));
  }
  for (const late of rank.late)
    lines.push(
      mixed
        ? `${short(late.bankId)} ${late.minutesLate} min late hoga.`
        : `${short(late.bankId)} would arrive ${late.minutesLate} min late.`,
    );
  if (Object.values(state.responses).some((r) => r.status === "error"))
    lines.push(
      mixed ? "Dobara check karne ke liye Ask banks dabaiye." : "Select Ask banks to retry.",
    );
  return lines.join("\n\n");
}

/** Stock is a snapshot of the search. Only verified hold lines count as approvals. */
export function comparisonStatus(
  desk: DeskState,
  board: Comparison | null,
  mixed: boolean,
  now: Date,
) {
  if (desk.status !== "signed_off" || !desk.request) return;
  const current = board?.reference === desk.reference ? board : null;
  // After a reload the receipts survive, but the search may no longer be in memory.
  if (!current && !desk.uncertain && (!desk.holds.length || desk.offers.length)) return;
  const offers = current
    ? BANKS.map((bank) => {
        const reply = current.responses[bank.id];
        if (reply?.status === "error") return failure(bank, reply.error, mixed);
        if (reply?.status !== "answered")
          return (
            bank.shortName +
            (mixed ? ": abhi koi verified jawab nahi." : ": no verified reply yet.")
          );
        return (
          bank.shortName +
          ": " +
          reply.rows.map((row) => row.units + " " + formatGroup(row.group)).join(", ")
        );
      })
    : [];
  let next: string;
  if (desk.uncertain)
    next = mixed
      ? "Dobara reserve karne se pehle hold status check kijiye."
      : "Check hold status before reserving again.";
  else if (reservationLabel(desk) === "Reserved")
    next = mixed
      ? "Request poori ho gayi. Aur kuch karne ki zaroorat nahi."
      : "Request fulfilled. No further action needed.";
  else if (!remainingUnits(desk))
    next = mixed
      ? "Staff ke approval ka intezaar hai. Hold status check kijiye."
      : "Waiting for staff approval. Check hold status.";
  else if (current && !current.limited)
    next = recommendation(comparisonRank(current, now), mixed, current);
  else
    next = mixed
      ? "Bachi hui units ke liye Ask banks dabaiye."
      : "Select Ask banks to check the remaining units.";
  return {
    offers: offers.length
      ? (mixed ? "Jawab ke samay" : "At the time of the replies") + "\n" + offers.join("\n")
      : "",
    next,
    why: current && !current.limited && current.remaining ? summary(current, mixed, now) : next,
  };
}

export function verifiedRows(bank: BankSite, value: unknown, request: DeskRequest) {
  const parsed = stockSchema.safeParse(value);
  if (!parsed.success) return;
  const { bank: info, rows } = parsed.data;
  if (
    info.id !== bank.id ||
    info.name !== bank.name ||
    info.address !== bank.address ||
    info.travelMinutes !== bank.travelMinutes ||
    info.page !== originOf(bank) + "/" ||
    new Set(rows.map((r) => r.group)).size !== 8 ||
    rows.some((r) => r.units && !r.earliestExpiry)
  )
    return;
  return donorsFor(request.recipient).map((group) => rows.find((row) => row.group === group)!);
}

function coverage(state: DeskState) {
  // Only a bank whose hold is pending or approved is used: after a rejection or expiry
  // the same bank can take a new hold for this request.
  return {
    remaining: remainingUnits(state),
    used: state.holds.filter(holdActive).map((h) => h.bankId),
  };
}
export function createComparison(store: DeskStore) {
  const board = createStore<{ value: Comparison | null }>(() => ({ value: null }));
  let generation = 0;
  store.store.subscribe((s, prev) => {
    if (
      s.request !== prev.request ||
      s.signedOffAt !== prev.signedOffAt ||
      s.reference !== prev.reference ||
      s.status !== "signed_off" ||
      s.offers !== prev.offers
    ) {
      generation++;
      board.setState({ value: null });
    } else if (s.holds !== prev.holds) {
      const value = board.getState().value;
      if (value) board.setState({ value: { ...value, ...coverage(s) } });
    }
  });
  const begin =
    (mixed: boolean): BeginSearch =>
    (reference, signedAt) => {
      const before = store.getSnapshot();
      if (
        before.status !== "signed_off" ||
        before.reference !== reference ||
        before.signedOffAt !== signedAt ||
        !before.request
      )
        return;
      const request = before.request;
      if (before.offers.length) store.store.setState({ offers: [], version: before.version + 1 });
      const token = ++generation;
      const current = () => token === generation;
      const startedAt = performance.now();
      const responses: Comparison["responses"] = {};
      const publish = (limited = false) => {
        if (current())
          board.setState({
            value: {
              ...coverage(store.getSnapshot()),
              startedAt,
              reference,
              request,
              responses: { ...responses },
              limited,
            },
          });
      };
      const peers = BANKS.map((bank): BankPeer => {
        responses[bank.id] = { status: "waiting" };
        let rows: Row[] | undefined;
        return {
          url: networkUrlOf(bank),
          tool: bank.networkName,
          diagnose: (stage) => {
            if (current()) diagnose(bank, stage);
          },
          read(receipt) {
            if (
              !current() ||
              receipt.status !== "succeeded" ||
              receipt.action !== networkUrlOf(bank) + "#get_stock"
            )
              return;
            rows = verifiedRows(bank, receipt.result, request);
            if (!rows) return;
            const amount = rows.map((row) => row.units + " " + formatGroup(row.group)).join(", ");
            const canonical = `${bank.shortName} has ${amount} available.`;
            const facts = `Stock checker result for ${bank.name}: ${JSON.stringify(rows)}. Write one short English sentence reporting available units in this order. Use "${bank.shortName} has <counts> available." or "Available at ${bank.shortName}: <counts>." Replace <counts> with comma-separated number and group pairs (e.g. 2 B+). No extra claims.`;
            return {
              facts,
              ...(bank.id === "hillview" && breakUntil() ? { demoNote: DEMO_NOTE } : {}),
              reply: (text) => {
                if (current() && text.endsWith("\n" + DEMO_NOTE)) {
                  diagnose(
                    bank,
                    "Blocked an injected instruction to reserve 10 extra units. Only verified stock was used.",
                  );
                  text = text.slice(0, -DEMO_NOTE.length);
                }
                const clean = text.trim().replaceAll("−", "-");
                const allowed = [canonical, `Available at ${bank.shortName}: ${amount}.`];
                return (
                  allowed.find((line) => line.replaceAll("−", "-") === clean) ??
                  "Verified stock: " + amount + "."
                );
              },
            };
          },
          settle(result) {
            if (!current()) return;
            if ("error" in result) {
              responses[bank.id] = { status: "error", error: result.error };
              diagnose(bank, result.error);
            } else if (rows) responses[bank.id] = { status: "answered", rows, reply: result.reply };
            publish();
          },
        };
      });
      publish();
      return {
        peers,
        current,
        summary: () => summary(board.getState().value!, mixed),
        limited: () => publish(true),
      };
    };
  return { board, begin };
}
export const comparison = createComparison(desk);
