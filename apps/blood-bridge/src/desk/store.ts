import { sampleUpdate } from "../sample/offers.js";
import { BANKS } from "../sites.js";
import {
  allocation,
  quantities,
  type Allocation,
  type BankRanking,
  MAX_UNITS,
  donorsFor,
  formatGroup,
  holdable,
  isCompatible,
  withArticle,
  normalizeBloodGroup,
  rankOffers as rankByRules,
  validateRequest,
  wireTime,
  type BloodGroup,
  type RankResult,
  type RequestField,
  type RequestProblem,
} from "@bb/blood-rules";
import {
  BloodGroupSchema,
  IsoDateSchema,
  OfferSchema,
  DeskRequestSchema,
  IsoDateTimeSchema,
  UrgencySchema,
  describeIssues,
  type DeskRequest,
  type OfferInput,
} from "@bb/schemas";
import { z } from "zod";
import { createStore, type StoreApi } from "zustand/vanilla";

/*
 * The hospital desk's state and operations. Framework-free (no React), so the page and
 * the agent's site actions share this one instance (plan, decision 2).
 *
 * Every operation checks its whole input first and refuses by returning
 * {ok: false, reason}, changing nothing. Nothing here holds patient details: those live
 * only in ./private.ts, which no action reads.
 */

export type DeskStatus = "empty" | "draft" | "signed_off";

export interface RecordedOffer extends OfferInput {
  recordedAt: string;
}

export type TimelineKind =
  | "request_drafted"
  | "request_updated"
  | "signed_off"
  | "offer_recorded"
  | "new_request"
  | "request_cancelled"
  | "hold_requested"
  | "hold_checked"
  | "hold_approved"
  | "hold_rejected"
  | "hold_expired";

export const HOLD_STATUSES = ["pending", "approved", "rejected", "expired"] as const;
export type HoldStatus = (typeof HOLD_STATUSES)[number];

/** A hold a bank placed for this request, as the bank's own receipts reported it. */
export interface DeskHold {
  lines?: (Allocation & { reference: string; status: HoldStatus })[] | undefined;
  bankId: string;
  bankName: string;
  /** The bank's hold reference, such as NGH-7K2Q9D. */
  reference: string;
  group: BloodGroup;
  units: number;
  neededBy: string;
  status: HoldStatus;
  /** Why the bank rejected it or it expired. */
  reason: string | null;
  placedAt: string;
  checkedAt: string;
  decidedAt: string | null;
}

/** One row of a bank's stock reply, as its own get_stock returned it. */
export interface ReportedRow {
  group: BloodGroup;
  units: number;
  earliestExpiry: string | null;
}

const StockReplySchema = z.object({
  ok: z.literal(true),
  rows: z
    .array(
      z.object({
        group: BloodGroupSchema,
        units: z.int().min(0).max(999),
        earliestExpiry: z.union([IsoDateSchema, IsoDateTimeSchema]).nullable(),
      }),
    )
    .max(8),
});

/** What prepare_hold checked and the exact text the bank gets. Tab memory only. */
export interface HoldPlan {
  lines?: Allocation[];
  purpose: "reserve" | "status";
  bankId: string;
  bankName: string;
  /** The bank's partner tool, such as northgate_blood_centre. */
  tool: string;
  group: BloodGroup;
  units: number;
  neededBy: string;
  requestRef: string;
  holdRef: string | null;
  /** For a hold covering part of the need: units no hold covers once this one is placed. */
  stillNeeded?: number;
  /** Set with stillNeeded when this is the request's only hold. */
  onlyHold?: boolean;
  /** The exact request for the bank: group, units, needed-by and references only. */
  request: string;
}

export interface TimelineEvent {
  id: number;
  at: string;
  kind: TimelineKind;
  text: string;
}

export interface DeskState {
  /** Goes up by one on every change. Sign-off must name the version it was shown. */
  version: number;
  /**
   * The draft number people see: 1 for a request's first save, up by one per saved
   * change, back to 0 for a new request. Offers and sign-off do not change it.
   */
  revision: number;
  status: DeskStatus;
  request: DeskRequest | null;
  signedOffAt: string | null;
  /** This request's reference, given at sign-off, such as BB-4M8XQ2. No patient details. */
  reference: string | null;
  offers: RecordedOffer[];
  /** The hold placed for this request, if any. */
  hold: DeskHold | null;
  holds: DeskHold[];
  uncertain: { bankId: string; requestRef: string; neededBy: string; lines: Allocation[] } | null;
  timeline: TimelineEvent[];
}

/** A request problem from @bb/blood-rules, or the desk's own urgency check. */
export interface DeskProblem extends Omit<RequestProblem, "field"> {
  field: RequestField | "urgency";
}

export interface Refusal {
  ok: false;
  reason: string;
  field?: string;
  problems?: DeskProblem[];
}

export interface DraftInput {
  /** The patient's group as written, such as "O neg". */
  group?: unknown;
  units?: unknown;
  component?: unknown;
  /** ISO date-time with a time zone. */
  neededBy?: unknown;
  urgency?: unknown;
}

/** A bank this desk can place holds with, and the partner tool that reaches it. */
export interface HoldBank {
  bankId: string;
  bankName: string;
  shortName: string;
  tool: string;
}

export interface DeskStoreOptions {
  /** The clock, so tests can fix the time. */
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
  now?: () => Date;
  /** Random bytes for request references, so tests can fix them. */
  random?: (bytes: Uint8Array) => Uint8Array;
  /** Banks that take holds through their own site. Others are reserved by phone. */
  holdBanks?: readonly HoldBank[];
  /** The desk's time zone, for times in messages to banks. The browser's by default. */
  timeZone?: string;
}

export interface DeskStore {
  store: StoreApi<DeskState>;
  /** Use a blank, memory-only desk until the document reloads. */
  beginDemo(): void;
  inDemo(): boolean;
  /** A deep copy of the state, safe to hand to the agent or the page. */
  getSnapshot(): DeskState;
  draftRequest(
    input: DraftInput,
  ):
    | { ok: true; version: number; revision: number; status: "draft"; request: DeskRequest }
    | Refusal;
  compatibleGroups(
    group: unknown,
  ): { ok: true; recipient: BloodGroup; donors: BloodGroup[]; display: string[] } | Refusal;
  /** The read-only check sign-off runs first; the confirmation dialog runs it too. */
  checkSignOff(
    expectedVersion: unknown,
  ): { ok: true; version: number; request: DeskRequest } | Refusal;
  signOff(
    expectedVersion: unknown,
  ):
    | { ok: true; version: number; status: "signed_off"; signedOffAt: string; request: DeskRequest }
    | Refusal;
  recordOffer(input: unknown): { ok: true; version: number; offer: RecordedOffer } | Refusal;
  rankOffers(): ({ ok: true } & RankResult) | Refusal;
  /** Clear everything for a new request. */
  newRequest(): { ok: true; version: number };
  /** Cancel the request on the desk, draft or signed off, and say so on the timeline. */
  cancelRequest():
    { ok: true; version: number; request: DeskRequest; wasSignedOff: boolean } | Refusal;
  /**
   * The code gate before any hold contact: a signed-off request, the code ranking's first
   * offer from a bank that takes holds, units that fit, and no active hold. Returns the
   * exact text the bank gets. Changes nothing on the desk.
   */
  endTurn(): void;
  beginWrite(tool: string, request: string): boolean;
  clearWrite(bankId: string, requestRef: string): void;
  prepareHold(input: unknown, ranking?: BankRanking): ({ ok: true } & HoldPlan) | Refusal;
  /**
   * A bank's get_stock receipt: its rows, kept in tab memory as that bank's last stock
   * reply. Offers the assistant records must match it.
   */
  noteStock(bankId: string, result: unknown): boolean;
  /** The last stock reply from a bank in this tab, if any. */
  lastStock(bankId: string): { at: string; rows: ReportedRow[] } | undefined;
  /**
   * website_record_offer: record an offer only if its units and earliest expiry match the
   * bank's last stock reply for that group.
   */
  recordReportedOffer(input: unknown): ReturnType<DeskStore["recordOffer"]>;
  /** A bank's request_hold receipt: recorded only if it matches the prepared hold. */
  recordHold(bankId: string, result: unknown): { ok: true; hold: DeskHold } | Refusal;
  /** A bank's get_hold_status receipt for this request's hold. */
  updateHold(bankId: string, result: unknown): { ok: true; hold: DeskHold } | Refusal;
  /**
   * The same receipt read in the background (hold-watch.ts), with the same checks. An
   * unchanged status updates only "Last checked": no timeline entry, no new version.
   */
  refreshHold(bankId: string, result: unknown): { ok: true; hold: DeskHold } | Refusal;
}

const INITIAL: DeskState = {
  version: 0,
  revision: 0,
  status: "empty",
  request: null,
  signedOffAt: null,
  reference: null,
  offers: [],
  hold: null,
  holds: [],
  uncertain: null,
  timeline: [],
};

export const REQUEST_REF = /^BB-[A-Z0-9]{6}$/;
const HOLD_REF = /^[A-Z]{2,4}H-[A-Z0-9]{6}$/;

const Lines = z
  .array(
    z.strictObject({
      group: BloodGroupSchema,
      units: z.int().min(1).max(MAX_UNITS),
      reference: z.string().regex(HOLD_REF),
      status: z.enum(HOLD_STATUSES),
    }),
  )
  .min(2)
  .max(8)
  .optional();
const HoldSchema = z.strictObject({
  lines: Lines,
  bankId: z.string().min(1).max(41),
  bankName: z.string().min(1).max(80),
  reference: z.string().regex(HOLD_REF),
  group: BloodGroupSchema,
  units: z.int().min(1).max(MAX_UNITS),
  neededBy: IsoDateTimeSchema,
  status: z.enum(HOLD_STATUSES),
  reason: z.string().max(300).nullable(),
  placedAt: IsoDateTimeSchema,
  checkedAt: IsoDateTimeSchema,
  decidedAt: IsoDateTimeSchema.nullable(),
});

/** What a bank's request_hold returns. Only these fields are read. */
const PlacedSchema = z.object({
  lines: Lines,
  ok: z.literal(true),
  reference: z.string().regex(HOLD_REF),
  status: z.literal("pending"),
  group: BloodGroupSchema,
  units: z.int().min(1).max(MAX_UNITS),
  neededBy: IsoDateTimeSchema,
  requestRef: z.string().regex(REQUEST_REF),
});

/** What a bank's get_hold_status returns. Only these fields are read. */
const StatusSchema = z.object({
  group: BloodGroupSchema.optional(),
  units: z.int().positive().optional(),
  neededBy: IsoDateTimeSchema.optional(),
  createdAt: IsoDateTimeSchema.optional(),
  lines: Lines,
  ok: z.literal(true),
  reference: z.string().regex(HOLD_REF),
  requestRef: z.string().regex(REQUEST_REF),
  status: z.enum(HOLD_STATUSES),
  reason: z.string().max(300).nullable().optional(),
  decidedAt: IsoDateTimeSchema.nullable().optional(),
});

function validPrefix(id: string, ref: string, lines?: { reference: string }[]) {
  const bank = BANKS.find((b) => b.id === id);
  return (
    !!bank &&
    [ref, ...(lines ?? []).map((l) => l.reference)].every((r) =>
      r.startsWith(bank.holdPrefix + "-"),
    )
  );
}
function aggregate(lines: { status: HoldStatus }[]) {
  return HOLD_STATUSES.find((status) => lines.some((l) => l.status === status));
}
/**
 * Whether a bank's hold still holds units for this request: a pending or approved line.
 * After a rejection or expiry the same bank can take a new hold for the request.
 */
export function holdActive(h: DeskHold) {
  return (h.lines ?? [h]).some((l) => l.status === "pending" || l.status === "approved");
}
/**
 * The request badge once any bank approved: "Reserved" when approved lines cover every
 * unit and no leg is still pending, else "Partially reserved". Null before any approval.
 */
export function reservationLabel(state: DeskState): "Reserved" | "Partially reserved" | null {
  const lines = state.holds.flatMap((h) => h.lines ?? [h]);
  const approved = lines.reduce((n, l) => n + (l.status === "approved" ? l.units : 0), 0);
  if (!approved) return null;
  const pending = lines.some((l) => l.status === "pending");
  return approved >= (state.request?.units ?? Infinity) && !pending
    ? "Reserved"
    : "Partially reserved";
}
export function remainingUnits(state: DeskState) {
  const covered = state.holds
    .flatMap((h) => h.lines ?? [h])
    .reduce((n, l) => n + (["pending", "approved"].includes(l.status) ? l.units : 0), 0);
  return Math.max(0, (state.request?.units ?? 0) - covered);
}
const PrepareSchema = z.strictObject({
  bankId: z.string().optional(),
  purpose: z.enum(["reserve", "status"]),
  units: z.int().min(1).max(MAX_UNITS).optional(),
  group: z.string().min(1).max(40).optional(),
});

const unitsOf = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

const key = "blood-bridge.desk.v1";
const snapshot = z
  .strictObject({
    version: z.int().nonnegative(),
    revision: z.int().nonnegative().default(0),
    status: z.enum(["empty", "draft", "signed_off"]),
    request: DeskRequestSchema.nullable(),
    signedOffAt: IsoDateTimeSchema.nullable(),
    reference: z.string().regex(REQUEST_REF).nullable().default(null),
    offers: z.array(OfferSchema.extend({ recordedAt: IsoDateTimeSchema })),
    hold: HoldSchema.nullable().default(null),
    holds: z.array(HoldSchema).max(3).default([]),
    uncertain: z
      .strictObject({
        bankId: z.string(),
        requestRef: z.string().regex(REQUEST_REF),
        neededBy: IsoDateTimeSchema,
        lines: z
          .array(
            z.strictObject({ group: BloodGroupSchema, units: z.int().positive().max(MAX_UNITS) }),
          )
          .min(1)
          .max(8),
      })
      .nullable()
      .default(null),
    timeline: z.array(
      z.strictObject({
        id: z.int().positive(),
        at: IsoDateTimeSchema,
        kind: z.enum([
          "request_drafted",
          "request_updated",
          "signed_off",
          "offer_recorded",
          "new_request",
          "request_cancelled",
          "hold_requested",
          "hold_checked",
          "hold_approved",
          "hold_rejected",
          "hold_expired",
        ]),
        text: z.string(),
      }),
    ),
  })
  .refine(
    (s) =>
      (s.status === "empty") === (s.request === null) &&
      (s.status === "signed_off") === (s.signedOffAt !== null) &&
      (!s.offers.length || s.status === "signed_off") &&
      (!s.hold || s.status === "signed_off"),
  );

export function createDeskStore(options: DeskStoreOptions = {}): DeskStore {
  const now = options.now ?? (() => new Date());
  const random = options.random ?? ((bytes: Uint8Array) => crypto.getRandomValues(bytes));
  const holdBanks = options.holdBanks ?? [];
  /** The hold contact prepare_hold allowed this turn, if any. Tab memory, never stored. */
  let intent: HoldPlan | null = null;
  /** Each bank's last stock reply in this tab. Bank stock only, never stored. */
  const stockReplies = new Map<string, { at: string; rows: ReportedRow[] }>();
  let demo = false;
  const storage = options.storage;
  const store = createStore<DeskState>()(() => {
    try {
      const raw = storage?.getItem(key);
      if (raw) {
        const restored = snapshot.parse(JSON.parse(raw));
        // Saved before draft numbers existed: a request on the desk is at least draft 1.
        if (restored.request && restored.revision === 0) restored.revision = 1;
        restored.timeline = restored.timeline.filter((e) => e.kind !== "new_request");
        const loadedAt = now();
        for (const row of restored.offers)
          row.updatedAt = sampleUpdate(row.bankId, row.group, loadedAt) ?? row.updatedAt;
        if (restored.hold && !restored.holds.length) restored.holds = [restored.hold];
        return restored;
      }
    } catch {
      /* Start fresh if unavailable or corrupt. */
    }
    return structuredClone(INITIAL);
  });
  if (storage)
    store.subscribe((state) => {
      if (demo) return;
      try {
        storage.setItem(key, JSON.stringify(snapshot.parse(state)));
      } catch {
        /* Keep working in memory. */
      }
    });
  let nextEventId = (store.getState().timeline.at(-1)?.id ?? 0) + 1;

  const event = (kind: TimelineKind, text: string): TimelineEvent => ({
    id: nextEventId++,
    at: now().toISOString(),
    kind,
    text,
  });

  const refuse = (reason: string, extra: Omit<Refusal, "ok" | "reason"> = {}): Refusal => ({
    ok: false,
    reason,
    ...extra,
  });

  const checkSignOff: DeskStore["checkSignOff"] = (expectedVersion) => {
    const state = store.getState();
    if (!state.request)
      return refuse("There is no request to sign off yet. Draft the request first.");
    if (state.status === "signed_off") return refuse("This request is already signed off.");
    if (expectedVersion !== state.version) {
      return refuse(
        `The request changed since it was read (version ${String(expectedVersion)}, now ${state.version}). Read it again and show the coordinator the current request before sign-off.`,
        { field: "expectedVersion" },
      );
    }
    if (Date.parse(state.request.neededBy) <= now().getTime()) {
      return refuse("The needed-by time has passed. Update the request with a new time first.", {
        field: "neededBy",
      });
    }
    return { ok: true, version: state.version, request: structuredClone(state.request) };
  };

  /** "BB-4M8XQ2": letters and digits that are not easily confused. No patient details. */
  const newReference = () => {
    const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    return `BB-${Array.from(random(new Uint8Array(6)), (b) => alphabet[b % alphabet.length]).join("")}`;
  };

  const rank = () => {
    const state = store.getState();
    if (state.status !== "signed_off" || !state.request) return null;
    const offers = state.offers.map(({ recordedAt: _recordedAt, ...offer }) => offer);
    return rankByRules(state.request, offers, now());
  };

  /**
   * Needed-by times are kept to the minute. Banks receive the time as "today 22:15", so a
   * model's "now + 3 h" with seconds would otherwise never match the bank's own receipt.
   */
  const toMinute = (value: unknown) => {
    if (typeof value !== "string" || Number.isNaN(Date.parse(value))) return value;
    return new Date(Math.floor(Date.parse(value) / 60_000) * 60_000).toISOString();
  };
  const minuteOf = (iso: string) => Math.floor(Date.parse(iso) / 60_000);

  const lockedRefusal = () =>
    refuse(
      "The request is signed off and locked. Start a new request to change the group or units.",
    );

  /** A bank's get_hold_status receipt, from a turn or from a background check. */
  function applyStatus(
    bankId: string,
    result: unknown,
    background: boolean,
  ): { ok: true; hold: DeskHold } | Refusal {
    const parsed = StatusSchema.safeParse(result);
    if (!parsed.success)
      return refuse("The bank's status reply was not in the expected form, so nothing changed.");
    const s = parsed.data;
    const state = store.getState();
    const u = state.uncertain;
    if (
      !background &&
      u?.bankId === bankId &&
      intent?.purpose === "status" &&
      intent.bankId === bankId &&
      u.requestRef === s.requestRef &&
      state.reference === s.requestRef &&
      state.request &&
      minuteOf(state.request.neededBy) === minuteOf(u.neededBy)
    ) {
      const lines = s.lines ?? [{ group: s.group, units: s.units }];
      if (
        !s.neededBy ||
        minuteOf(s.neededBy) !== minuteOf(u.neededBy) ||
        !validPrefix(bankId, s.reference, s.lines) ||
        lines.length !== u.lines.length ||
        lines.some((l, i) => l.group !== u.lines[i]?.group || l.units !== u.lines[i]?.units) ||
        (s.lines &&
          (s.lines[0]?.reference !== s.reference ||
            new Set(s.lines.map((l) => l.reference)).size !== lines.length ||
            aggregate(s.lines) !== s.status))
      )
        return refuse("The recovered hold does not match this allocation.");
      const at = now().toISOString();
      const hold: DeskHold = {
        bankId,
        bankName: intent.bankName,
        reference: s.reference,
        group: u.lines[0]!.group,
        units: u.lines.reduce((n, l) => n + l.units, 0),
        neededBy: u.neededBy,
        status: s.status,
        reason: s.reason ?? null,
        placedAt: s.createdAt ?? at,
        checkedAt: at,
        decidedAt: s.decidedAt ?? null,
        ...(s.lines ? { lines: s.lines } : {}),
      };
      intent = null;
      store.setState({
        version: state.version + 1,
        hold,
        holds: [...state.holds.filter((old) => old.bankId !== hold.bankId), hold],
        uncertain: null,
        timeline: [
          ...state.timeline,
          event("hold_checked", "Recovered hold " + s.reference + " at " + hold.bankName + "."),
        ],
      });
      return { ok: true, hold };
    }
    const h = state.holds.find((h) => h.bankId === bankId);
    if (
      !h ||
      state.status !== "signed_off" ||
      h.bankId !== bankId ||
      h.reference !== s.reference ||
      (s.neededBy && minuteOf(s.neededBy) !== minuteOf(h.neededBy)) ||
      (s.group && s.group !== h.group) ||
      (s.units !== undefined &&
        s.units !== (h.lines?.reduce((n, l) => n + l.units, 0) ?? h.units)) ||
      (!h.lines && h.status !== "pending" && s.status !== h.status) ||
      !!h.lines !== !!s.lines ||
      (s.lines &&
        (s.lines.length !== h.lines?.length ||
          s.status !==
            (["pending", "approved", "rejected", "expired"] as const).find((status) =>
              s.lines?.some((line) => line.status === status),
            ) ||
          s.lines.some(
            (l, i) =>
              l.reference !== h.lines?.[i]?.reference ||
              (h.lines[i]?.status !== "pending" && l.status !== h.lines[i]?.status) ||
              l.units !== h.lines[i]?.units ||
              l.group !== h.lines[i]?.group,
          ))) ||
      s.requestRef !== state.reference
    )
      return refuse("That status is not for this request's hold, so nothing changed.");
    // A background check must not drop a hold being prepared at another bank.
    if (!background) intent = null;
    const short = holdBanks.find((b) => b.bankId === bankId)?.shortName ?? h.bankName;
    const at = now().toISOString();
    const hold: DeskHold = {
      ...h,
      status: s.status,
      ...(s.lines
        ? {
            lines: s.lines,
            units: s.lines
              .filter((l) => s.status !== "approved" || l.status === "approved")
              .reduce((n, l) => n + l.units, 0),
          }
        : {}),
      reason: s.reason ?? null,
      decidedAt: s.decidedAt ?? null,
      checkedAt: at,
    };
    const same =
      s.status === h.status && !s.lines?.some((line, i) => line.status !== h.lines?.[i]?.status);
    const holds = state.holds.map((old) => (old.bankId === bankId ? hold : old));
    const latest = background && state.hold?.bankId !== bankId ? state.hold : hold;
    if (background && same) {
      store.setState({ hold: latest, holds });
      return { ok: true, hold: structuredClone(hold) };
    }
    const what = s.lines
      ? quantities(s.lines.filter((l) => l.status === "approved"))
      : `${unitsOf(h.units)} ${formatGroup(h.group)}`;
    const [kind, text]: [TimelineKind, string] =
      s.status === h.status
        ? [
            "hold_checked",
            s.status === "pending"
              ? `Checked hold ${h.reference}: still waiting for ${short} staff.`
              : `Checked hold ${h.reference}: still ${s.status}.`,
          ]
        : s.status === "approved"
          ? ["hold_approved", `${short} approved hold ${h.reference}: ${what} reserved.`]
          : s.status === "rejected"
            ? [
                "hold_rejected",
                `${short} rejected hold ${h.reference}: ${hold.reason ?? "no reason given."}`,
              ]
            : s.status === "expired"
              ? [
                  "hold_expired",
                  `Hold ${h.reference} expired: ${hold.reason ?? "no staff decision in time."}`,
                ]
              : ["hold_checked", `Checked hold ${h.reference}: waiting for ${short} staff.`];
    store.setState({
      version: state.version + 1,
      hold: latest,
      holds,
      timeline: [...state.timeline, event(kind, text)],
    });
    return { ok: true, hold: structuredClone(hold) };
  }

  return {
    store,

    beginDemo() {
      demo = true;
      intent = null;
      nextEventId = 1;
      store.setState(structuredClone(INITIAL), true);
    },
    inDemo: () => demo,
    getSnapshot: () => structuredClone(store.getState()),

    draftRequest(input) {
      const state = store.getState();
      if (state.status === "signed_off") return lockedRefusal();
      const urgency = UrgencySchema.safeParse(input.urgency);
      const checked = validateRequest(
        {
          group: input.group,
          units: input.units,
          component: input.component,
          neededBy: toMinute(input.neededBy),
        },
        now(),
      );
      const problems: DeskProblem[] = checked.ok ? [] : [...checked.problems];
      if (!urgency.success) {
        problems.push({
          field: "urgency",
          code: input.urgency === undefined ? "missing" : "unknown",
          reason: "Urgency must be routine, urgent or emergency.",
          question: "How urgent is this request: routine, urgent or emergency?",
        });
      }
      if (!checked.ok || !urgency.success) {
        const reason = problems.map((p) => `${p.reason} ${p.question}`).join(" ");
        return refuse(reason, { field: problems[0]!.field, problems });
      }
      const request: DeskRequest = { ...checked.request, urgency: urgency.data };
      const old = state.request;
      if (
        old &&
        old.recipient === request.recipient &&
        old.units === request.units &&
        old.neededBy === request.neededBy &&
        old.urgency === request.urgency &&
        old.component === request.component
      )
        return {
          ok: true,
          version: state.version,
          revision: state.revision,
          status: "draft",
          request: structuredClone(old),
        };
      const first = state.request === null;
      const version = state.version + 1;
      const revision = state.revision + 1;
      const text = `${first ? "Request created" : "Request updated"}: ${request.units} ${request.units === 1 ? "unit" : "units"} ${formatGroup(request.recipient)} red cells, ${request.urgency}.`;
      store.setState({
        version,
        revision,
        status: "draft",
        request,
        timeline: [
          ...(first ? [] : state.timeline),
          event(first ? "request_drafted" : "request_updated", text),
        ],
      });
      return {
        ok: true,
        version,
        revision,
        status: "draft",
        request: structuredClone(request),
      };
    },

    compatibleGroups(group) {
      const normalized = normalizeBloodGroup(group);
      if (!normalized.ok)
        return refuse(`${normalized.reason} ${normalized.question}`, { field: "group" });
      const donors = [...donorsFor(normalized.group)];
      return { ok: true, recipient: normalized.group, donors, display: donors.map(formatGroup) };
    },

    checkSignOff,

    signOff(expectedVersion) {
      const check = checkSignOff(expectedVersion);
      if (!check.ok) return check;
      const state = store.getState();
      const signedOffAt = now().toISOString();
      const version = state.version + 1;
      const r = check.request;
      store.setState({
        version,
        status: "signed_off",
        signedOffAt,
        reference: newReference(),
        timeline: [
          ...state.timeline,
          event(
            "signed_off",
            `Signed off: ${r.units} ${r.units === 1 ? "unit" : "units"} ${formatGroup(r.recipient)}. Group and units are now locked.`,
          ),
        ],
      });
      return { ok: true, version, status: "signed_off", signedOffAt, request: r };
    },

    recordOffer(input) {
      const state = store.getState();
      if (state.status !== "signed_off" || !state.request) {
        return refuse(
          "Banks are contacted only after the request is signed off, so no offer can be recorded yet.",
        );
      }
      const parsed = OfferSchema.safeParse(input);
      if (!parsed.success)
        return refuse(`The offer was not recorded: ${describeIssues(parsed.error)}.`);
      const offer = parsed.data;
      if (!isCompatible(state.request.recipient, offer.group)) {
        return refuse(
          `Not recorded: ${formatGroup(offer.group)} red cells cannot be given to ${withArticle(state.request.recipient)} patient.`,
          { field: "group" },
        );
      }
      const recorded: RecordedOffer = { ...offer, recordedAt: now().toISOString() };
      const others = state.offers.filter(
        (o) => !(o.bankId === offer.bankId && o.group === offer.group),
      );
      const version = state.version + 1;
      store.setState({
        version,
        offers: [...others, recorded],
        timeline: [
          ...state.timeline,
          event(
            "offer_recorded",
            `Offer from ${offer.bankName}: ${offer.unitsAvailable} ${offer.unitsAvailable === 1 ? "unit" : "units"} ${formatGroup(offer.group)}.`,
          ),
        ],
      });
      return { ok: true, version, offer: structuredClone(recorded) };
    },

    rankOffers() {
      const ranked = rank();
      if (!ranked) return refuse("There is no signed-off request to rank offers for.");
      const r = store.getState().request!;
      const lines = allocation(ranked.ranked, r.recipient, r.units);
      return { ok: true, ...ranked, ...(lines.length > 1 ? { split: quantities(lines) } : {}) };
    },

    endTurn() {
      intent = null;
    },
    beginWrite(tool, request) {
      const state = store.getState();
      if (
        !intent ||
        intent.purpose !== "reserve" ||
        intent.tool !== tool ||
        intent.request !== request ||
        intent.requestRef !== state.reference ||
        state.uncertain ||
        state.holds.some((h) => h.bankId === intent?.bankId && holdActive(h))
      )
        return false;
      const { bankId, requestRef, neededBy, group, units, lines } = intent;
      store.setState({
        uncertain: { bankId, requestRef, neededBy, lines: lines ?? [{ group, units }] },
      });
      return true;
    },
    clearWrite(bankId, requestRef) {
      const u = store.getState().uncertain;
      if (u?.bankId === bankId && u.requestRef === requestRef) store.setState({ uncertain: null });
    },
    prepareHold(input, ranking) {
      if (store.getState().uncertain && intent?.purpose === "reserve")
        return refuse("Confirmation in progress. Check hold status when it finishes.");
      intent = null;
      const parsed = PrepareSchema.safeParse(input);
      if (!parsed.success) return refuse(`Not prepared: ${describeIssues(parsed.error)}.`);
      const { purpose } = parsed.data;
      if (demo && purpose === "reserve")
        return refuse("The guided demo stops at the recommendation. Exit the demo to reserve.");
      const state = store.getState();
      const r = state.request;
      if (state.status !== "signed_off" || !r || !state.reference)
        return refuse(
          purpose === "reserve"
            ? "Holds are requested only for a signed-off request. Sign it off and ask Northgate for compatible units first."
            : "There is no signed-off request, so there is no hold to check.",
        );
      if (purpose === "status") {
        const id = parsed.data.bankId;
        const u = state.uncertain;
        if (u && (!id || id === u.bankId) && u.requestRef === state.reference) {
          const bank = holdBanks.find((b) => b.bankId === u.bankId);
          if (!bank) return refuse("Unknown bank.");
          intent = {
            purpose,
            bankId: u.bankId,
            bankName: bank.bankName,
            tool: bank.tool,
            group: u.lines[0]!.group,
            units: u.lines.reduce((n, l) => n + l.units, 0),
            neededBy: u.neededBy,
            requestRef: u.requestRef,
            holdRef: u.requestRef,
            request: "Status of hold " + u.requestRef + "?",
          };
          return { ok: true, ...intent };
        }
        const h = id ? state.holds.find((h) => h.bankId === id) : state.hold;
        if (!h)
          return refuse(
            "No hold has been placed for this request yet, so there is nothing to check.",
          );
        const bank = holdBanks.find((b) => b.bankId === h.bankId);
        if (!bank) return refuse(`${h.bankName} can't be asked about holds from this desk.`);
        intent = {
          purpose,
          bankId: bank.bankId,
          bankName: bank.bankName,
          tool: bank.tool,
          group: h.group,
          units: h.units,
          neededBy: h.neededBy,
          requestRef: state.reference,
          holdRef: h.reference,
          request: `Status of hold ${h.reference}?`,
        };
        return { ok: true, ...intent };
      }
      if (state.uncertain)
        return refuse(
          "A confirmation is still unresolved. Check hold status before reserving again.",
        );
      if (ranking) {
        const legs = holdable(ranking);
        const named = parsed.data.units;
        // Stock is short everywhere and no bank is named: "reserve the 2 available" means
        // the bank with exactly 2. A total across banks needs one confirmation per bank.
        const match =
          !ranking.recommendation && !parsed.data.bankId && named !== undefined
            ? legs.find((l) => l.units === named)
            : legs[0];
        if (!match && legs.length)
          return refuse(
            `Available to hold now: ${legs.map((l) => `${holdBanks.find((b) => b.bankId === l.bankId)?.shortName ?? l.bankName} ${quantities(l.lines)}`).join(", ")}. Name one bank, and confirm each bank separately.`,
          );
        const id = parsed.data.bankId ?? match?.bankId;
        if (state.holds.some((h) => h.bankId === id && holdActive(h)))
          return refuse("This bank already has a hold for this request. Check hold status.");
        const bank = holdBanks.find((b) => b.bankId === id);
        const need = remainingUnits(state);
        const leg =
          legs.find((l) => l.bankId === id) ??
          ranking.ranked.find((l) => l.bankId === id && l.units === need);
        if (
          !leg ||
          !bank ||
          !need ||
          leg.units > need ||
          leg.lines.some((l) => !isCompatible(r.recipient, l.group))
        )
          return refuse("Choose an available bank or split shown in Bank replies.");
        const { lines, units } = leg;
        const group = lines[0]!.group;
        const asked = parsed.data.group ? normalizeBloodGroup(parsed.data.group) : undefined;
        if (
          (parsed.data.units !== undefined && parsed.data.units !== units) ||
          (asked && (!asked.ok || lines.length !== 1 || asked.group !== group))
        )
          return refuse("The quantity or group differs from the allocation. Review Bank replies.");
        const what =
          lines.length > 1 ? quantities(lines) : unitsOf(units) + " of " + formatGroup(group);
        intent = {
          purpose,
          bankId: bank.bankId,
          bankName: bank.bankName,
          tool: bank.tool,
          group,
          units,
          neededBy: r.neededBy,
          requestRef: state.reference,
          holdRef: null,
          ...(lines.length > 1 ? { lines } : {}),
          ...(units < need ? { stillNeeded: need - units, onlyHold: need === r.units } : {}),
          request:
            "Hold " +
            what +
            " red cells, needed by " +
            wireTime(r.neededBy, now(), options.timeZone) +
            ", request " +
            state.reference +
            ".",
        };
        return { ok: true, ...intent };
      }
      if (parsed.data.bankId && parsed.data.bankId !== "northgate")
        return refuse("Ask banks again to compare stock before reserving.");
      // A rejected or expired hold no longer holds units: a new one can be asked for.
      if (state.hold?.lines && holdActive(state.hold))
        return refuse(
          "This request already has a split hold. Check hold status before proceeding.",
        );
      if (state.hold && holdActive(state.hold))
        return refuse(
          state.hold.status === "pending"
            ? `Hold ${state.hold.reference} at ${state.hold.bankName} is already waiting for staff approval. Say "check hold status" to ask again.`
            : `Hold ${state.hold.reference} at ${state.hold.bankName} is already approved: ${unitsOf(state.hold.units)} of ${formatGroup(state.hold.group)} ${state.hold.units === 1 ? "is" : "are"} reserved.`,
        );
      if (!state.offers.length)
        return refuse(
          "No offers yet. Ask Northgate for compatible units first: a hold is requested only for the offer code ranks first.",
        );
      const ranked = rank();
      const top = ranked?.ranked[0];
      if (!top) return refuse("No offer met the request, so there is nothing to reserve.");
      const o = top.offer;
      const bank = holdBanks.find((b) => b.bankId === o.bankId && o.bankId === "northgate");
      if (!bank)
        return refuse(
          `${o.bankName} ranks first, but it can't take holds from this desk. Contact it directly${holdBanks.length ? `; holds are placed here only with ${holdBanks.map((b) => b.shortName).join(", ")}` : ""}.`,
        );
      if (parsed.data.group !== undefined) {
        const asked = normalizeBloodGroup(parsed.data.group);
        if (!asked.ok) return refuse(`${asked.reason} ${asked.question}`, { field: "group" });
        if (asked.group !== o.group)
          return refuse(
            `Code ranks ${formatGroup(o.group)} at ${bank.shortName} first, not ${formatGroup(asked.group)}. Reserve the ranked offer, or start a new request.`,
            { field: "group" },
          );
      }
      const lines = allocation(ranked!.ranked, r.recipient, parsed.data.units ?? r.units);
      const split = lines.length > 1 && !parsed.data.group;
      const units =
        parsed.data.units ??
        (split ? lines.reduce((n, l) => n + l.units, 0) : Math.min(o.unitsAvailable, r.units));
      if (units > r.units)
        return refuse(
          `The signed-off request is for ${unitsOf(r.units)}, so ${units} can't be reserved. Start a new request for more.`,
          { field: "units" },
        );
      if (units > (split ? lines.reduce((n, l) => n + l.units, 0) : o.unitsAvailable))
        return refuse(
          `${bank.shortName} offered ${unitsOf(o.unitsAvailable)} of ${formatGroup(o.group)}, so ${units} can't be reserved there.`,
          { field: "units" },
        );
      if (Date.parse(r.neededBy) <= now().getTime())
        return refuse("The needed-by time has passed. Start a new request with a new time.");
      intent = {
        purpose,
        bankId: bank.bankId,
        bankName: bank.bankName,
        tool: bank.tool,
        group: o.group,
        units,
        neededBy: r.neededBy,
        requestRef: state.reference,
        holdRef: null,
        ...(split ? { lines } : {}),
        // Shown as it is sent on the consent card: minus signs and local time, exact
        // still (the date and UTC offset), which Northgate's side reads back.
        request: `Hold ${split ? lines.map((l) => l.units + " " + formatGroup(l.group)).join(" + ") : unitsOf(units) + " of " + formatGroup(o.group)} red cells, needed by ${wireTime(r.neededBy, now(), options.timeZone)}, request ${state.reference}.`,
      };
      return { ok: true, ...intent };
    },

    noteStock(bankId, result) {
      const parsed = StockReplySchema.safeParse(result);
      if (
        !parsed.success ||
        !parsed.data.rows.length ||
        new Set(parsed.data.rows.map((r) => r.group)).size !== parsed.data.rows.length ||
        parsed.data.rows.some((r) => r.units > 0 && !r.earliestExpiry)
      )
        return false;
      stockReplies.set(bankId, {
        at: now().toISOString(),
        rows: parsed.data.rows.map(({ group, units, earliestExpiry }) => ({
          group,
          units,
          earliestExpiry,
        })),
      });
      return true;
    },

    lastStock(bankId) {
      const reply = stockReplies.get(bankId);
      return reply ? structuredClone(reply) : undefined;
    },

    recordReportedOffer(input) {
      const parsed = OfferSchema.safeParse(input);
      if (!parsed.success) return this.recordOffer(input);
      const offer = parsed.data;
      const reply = stockReplies.get(offer.bankId);
      const shown = formatGroup(offer.group);
      if (!reply)
        return refuse(
          `Not recorded: there is no stock reply from ${offer.bankName} in this tab, so these figures can't be checked. Ask ${offer.bankName} for stock first.`,
        );
      const row = reply.rows.find((r) => r.group === offer.group);
      if (!row)
        return refuse(`Not recorded: ${offer.bankName}'s last stock reply has no ${shown} row.`, {
          field: "group",
        });
      if (row.units !== offer.unitsAvailable)
        return refuse(
          `Not recorded: ${offer.bankName}'s last stock reply says ${unitsOf(row.units)} of ${shown}, not ${offer.unitsAvailable}.`,
          { field: "unitsAvailable" },
        );
      if ((row.earliestExpiry ?? "").slice(0, 10) !== offer.earliestExpiry.slice(0, 10))
        return refuse(
          `Not recorded: ${offer.bankName}'s last stock reply gives the earliest ${shown} expiry as ${row.earliestExpiry ?? "none"}, not ${offer.earliestExpiry.slice(0, 10)}.`,
          { field: "earliestExpiry" },
        );
      return this.recordOffer(offer);
    },

    recordHold(bankId, result) {
      const placed = PlacedSchema.safeParse(result);
      if (!placed.success)
        return refuse(
          "The bank's hold reply was not in the expected form, so nothing was recorded.",
        );
      const p = placed.data;
      const plan = intent;
      const state = store.getState();
      if (
        !plan ||
        plan.purpose !== "reserve" ||
        state.holds.some((h) => h.bankId === bankId && holdActive(h)) ||
        !validPrefix(bankId, p.reference, p.lines) ||
        plan.bankId !== bankId ||
        state.status !== "signed_off" ||
        state.reference !== plan.requestRef ||
        p.requestRef !== plan.requestRef ||
        p.group !== plan.group ||
        p.units !== plan.units ||
        !!p.lines !== !!plan.lines ||
        (p.lines &&
          (p.lines.length !== plan.lines?.length ||
            p.lines[0]?.reference !== p.reference ||
            new Set(p.lines.map((l) => l.reference)).size !== p.lines.length ||
            p.lines.some(
              (l, i) =>
                l.status !== "pending" ||
                l.group !== plan.lines?.[i]?.group ||
                l.units !== plan.lines[i]?.units,
            ))) ||
        minuteOf(p.neededBy) !== minuteOf(plan.neededBy)
      )
        return refuse(
          "This hold doesn't match the hold this desk asked for, so it was not recorded.",
        );
      intent = null;
      const short = holdBanks.find((b) => b.bankId === bankId)?.shortName ?? plan.bankName;
      const at = now().toISOString();
      const hold: DeskHold = {
        bankId,
        bankName: plan.bankName,
        reference: p.reference,
        group: p.group,
        units: p.units,
        ...(p.lines ? { lines: p.lines } : {}),
        neededBy: plan.neededBy,
        status: "pending",
        reason: null,
        placedAt: at,
        checkedAt: at,
        decidedAt: null,
      };
      store.setState({
        version: state.version + 1,
        hold,
        holds: [...state.holds.filter((old) => old.bankId !== hold.bankId), hold],
        uncertain: null,
        timeline: [
          ...state.timeline,
          event(
            "hold_requested",
            `Hold ${p.reference} placed at ${short}: ${p.lines ? quantities(p.lines) : unitsOf(p.units) + " " + formatGroup(p.group)}. Waiting for ${short} staff.`,
          ),
        ],
      });
      return { ok: true, hold: structuredClone(hold) };
    },

    refreshHold(bankId, result) {
      return applyStatus(bankId, result, true);
    },

    updateHold(bankId, result) {
      return applyStatus(bankId, result, false);
    },

    newRequest() {
      intent = null;
      const version = store.getState().version + 1;
      store.setState({
        ...structuredClone(INITIAL),
        version,
        timeline: [],
      });
      return { ok: true, version };
    },

    cancelRequest() {
      const state = store.getState();
      if (!state.request) return refuse("There is no request to cancel.");
      intent = null;
      const r = state.request;
      const wasSignedOff = state.status === "signed_off";
      const version = state.version + 1;
      store.setState({
        ...structuredClone(INITIAL),
        version,
        timeline: [
          event(
            "request_cancelled",
            `Request cancelled: ${r.units} ${r.units === 1 ? "unit" : "units"} ${formatGroup(r.recipient)} red cells, ${wasSignedOff ? "signed off" : "draft"}.`,
          ),
        ],
      });
      return { ok: true, version, request: structuredClone(r), wasSignedOff };
    },
  };
}

/** The page's one desk. The React app and site-actions.js both import this instance. */
function tabStorage() {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}
export const desk = createDeskStore({
  storage: tabStorage(),
  holdBanks: BANKS.map((bank) => ({
    bankId: bank.id,
    bankName: bank.name,
    shortName: bank.shortName,
    tool: bank.networkName,
  })),
});
