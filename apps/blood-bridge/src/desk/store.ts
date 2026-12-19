import { sampleUpdate } from "../sample/offers.js";
import {
  donorsFor,
  formatGroup,
  isCompatible,
  withArticle,
  normalizeBloodGroup,
  rankOffers as rankByRules,
  validateRequest,
  type BloodGroup,
  type RankResult,
  type RequestField,
  type RequestProblem,
} from "@bb/blood-rules";
import {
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
  | "request_cancelled";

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
  offers: RecordedOffer[];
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

export interface DeskStoreOptions {
  /** The clock, so tests can fix the time. */
  storage?: Pick<Storage, "getItem" | "setItem"> | undefined;
  now?: () => Date;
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
}

const INITIAL: DeskState = {
  version: 0,
  revision: 0,
  status: "empty",
  request: null,
  signedOffAt: null,
  offers: [],
  timeline: [],
};

const key = "blood-bridge.desk.v1";
const snapshot = z
  .strictObject({
    version: z.int().nonnegative(),
    revision: z.int().nonnegative().default(0),
    status: z.enum(["empty", "draft", "signed_off"]),
    request: DeskRequestSchema.nullable(),
    signedOffAt: IsoDateTimeSchema.nullable(),
    offers: z.array(OfferSchema.extend({ recordedAt: IsoDateTimeSchema })),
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
        ]),
        text: z.string(),
      }),
    ),
  })
  .refine(
    (s) =>
      (s.status === "empty") === (s.request === null) &&
      (s.status === "signed_off") === (s.signedOffAt !== null) &&
      (!s.offers.length || s.status === "signed_off"),
  );

export function createDeskStore(options: DeskStoreOptions = {}): DeskStore {
  const now = options.now ?? (() => new Date());
  let demo = false;
  const storage = options.storage;
  const store = createStore<DeskState>()(() => {
    try {
      const raw = storage?.getItem(key);
      if (raw) {
        const restored = snapshot.parse(JSON.parse(raw));
        // Saved before draft numbers existed: a request on the desk is at least draft 1.
        if (restored.request && restored.revision === 0) restored.revision = 1;
        const loadedAt = now();
        for (const row of restored.offers)
          row.updatedAt = sampleUpdate(row.bankId, row.group, loadedAt) ?? row.updatedAt;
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

  const lockedRefusal = () =>
    refuse(
      "The request is signed off and locked. Start a new request to change the group or units.",
    );

  return {
    store,

    beginDemo() {
      demo = true;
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
          neededBy: input.neededBy,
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
      const text = `${first ? "Request created" : "Request updated"}: ${request.units} units ${formatGroup(request.recipient)} red cells, ${request.urgency}.`;
      store.setState({
        version,
        revision,
        status: "draft",
        request,
        timeline: [...state.timeline, event(first ? "request_drafted" : "request_updated", text)],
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
        timeline: [
          ...state.timeline,
          event(
            "signed_off",
            `Signed off: ${r.units} units ${formatGroup(r.recipient)}. Group and units are now locked.`,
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
            `Offer from ${offer.bankName}: ${offer.unitsAvailable} units ${formatGroup(offer.group)}.`,
          ),
        ],
      });
      return { ok: true, version, offer: structuredClone(recorded) };
    },

    rankOffers() {
      const state = store.getState();
      if (state.status !== "signed_off" || !state.request) {
        return refuse("There is no signed-off request to rank offers for.");
      }
      const offers = state.offers.map(({ recordedAt: _recordedAt, ...offer }) => offer);
      return { ok: true, ...rankByRules(state.request, offers, now()) };
    },

    newRequest() {
      const version = store.getState().version + 1;
      store.setState({
        ...structuredClone(INITIAL),
        version,
        timeline: [event("new_request", "New request started.")],
      });
      return { ok: true, version };
    },

    cancelRequest() {
      const state = store.getState();
      if (!state.request) return refuse("There is no request to cancel.");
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
export const desk = createDeskStore({ storage: tabStorage() });
