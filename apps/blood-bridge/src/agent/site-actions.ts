import { CHECK_IDS, MAX_UNITS } from "@bb/blood-rules";
import { URGENCIES } from "@bb/schemas";
import { formatISO } from "date-fns";
import { conversation } from "../desk/conversation.js";
import { desk } from "../desk/store.js";
import { comparison, comparisonRank, summary } from "../desk/comparison.js";
import { chatActivity } from "@bb/agent-kit";
import { BANKS, originOf } from "../sites.js";

/*
 * The hospital desk's site actions (docs/blood_bridge.md, section 7.3). The runtime loads
 * the built file, site-actions.js, through the manifest's actions.module and offers each
 * name in actions.agentTools to the agents as website_<name>.
 *
 * Every action wraps the desk store the page itself uses (one shared instance), so the
 * assistant and the page's own form follow the same rules. Refusals come back as
 * {ok: false, reason}; nothing here throws on bad input. No action reads or returns
 * patient details: they stay in ../desk/private.ts.
 */

/** The registry facade the runtime passes to registerActions. */
export interface ActionRegistryLike {
  register(definition: ActionDefinition): unknown;
}

export interface ActionDefinition {
  name: string;
  description: string;
  effect: "read" | "write" | "irreversible";
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => unknown;
}

const NO_ARGS = { type: "object", properties: {}, additionalProperties: false } as const;

/** The banks the agent may ask, with the link to give the coordinator for each. */
function banks() {
  return BANKS.map((bank) => ({
    bankId: bank.id,
    bankName: bank.name,
    tool: bank.networkName,
    page: `${originOf(bank)}/`,
    travelMinutes: bank.travelMinutes,
  }));
}

/** The model has no clock: give it the time now, with this browser's time zone. */
function clock() {
  const now = new Date();
  return {
    iso: formatISO(now),
    display: now.toLocaleString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}

export const ACTIONS: readonly ActionDefinition[] = [
  {
    name: "get_desk_state",
    description:
      'First every turn. Live status (empty/draft/signed_off), version and signedOffAt override chat. Includes request, offers, clock and banks. answers (status, next, help, why, time, left) are finished replies written by code, to give as they are; summary, neededIn and ranking answer timing and other questions; previous holds the last request for "same as before".',
    effect: "read",
    inputSchema: NO_ARGS,
    execute: () => {
      const { status, version, signedOffAt, reference, request, offers, hold, holds, uncertain } =
        desk.getSnapshot();
      return {
        status,
        version,
        signedOffAt,
        reference,
        request,
        offers,
        hold,
        heldBanks: [...holds.map((h) => h.bankId), ...(uncertain ? [uncertain.bankId] : [])],
        ...conversation.view(),
        ...conversation.brief(),
        ...comparisonAnswers(),
        now: clock(),
        banks: banks(),
      };
    },
  },
  {
    name: "draft_request",
    description:
      "Call it only when the visitor asks to create or change the request. Pass only the fields they gave; the site keeps the rest, checks them and asks what is missing or unusual.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        group: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description:
            'The patient\'s blood group exactly as the coordinator wrote it, such as "O neg".',
        },
        units: {
          type: "integer",
          minimum: 0,
          maximum: 1000,
          description: `Units of red cells the coordinator asked for. The site accepts 1 to ${MAX_UNITS}.`,
        },
        component: {
          type: "string",
          maxLength: 40,
          description: "The component if the coordinator named one. Leave out for red cells.",
        },
        neededBy: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description: "ISO 8601 date-time with desk clock offset.",
        },
        urgency: {
          type: "string",
          enum: [...URGENCIES],
          description: "routine, urgent or emergency, as the coordinator said.",
        },
        neededByText: {
          type: "string",
          maxLength: 60,
          description:
            'The time exactly as the coordinator wrote it, such as "at 9" or "tomorrow".',
        },
        confirm: {
          type: "array",
          maxItems: 3,
          items: { type: "string", enum: [...CHECK_IDS] },
          description: "Ids of open questions the coordinator just said yes to.",
        },
      },
    },
    execute: (args) => conversation.draft(args),
  },
  {
    name: "stop_request",
    description:
      "Call it only when the visitor asks to wait, cancel, start over, start a new request or undo the last change. The site does it and says what was and wasn't done.",
    effect: "write",
    inputSchema: {
      type: "object",
      properties: { mode: { type: "string", enum: ["wait", "cancel", "start_over", "undo"] } },
      required: ["mode"],
      additionalProperties: false,
    },
    execute: (args) => conversation.stop(args.mode),
  },
  {
    name: "compatible_groups",
    description: "Required compatibility check. Returns preferred donors in order.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["group"],
      properties: {
        group: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description: "The patient's blood group, as in the request.",
        },
      },
    },
    execute: (args) => desk.compatibleGroups(args.group),
  },
  {
    name: "sign_off_request",
    description: "Doctor confirmation locks group and units. Read current version first this turn.",
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["expectedVersion"],
      properties: {
        expectedVersion: {
          type: "integer",
          minimum: 0,
          description: "The version from website_get_desk_state in this turn.",
        },
      },
    },
    execute: (args) => desk.signOff(args.expectedVersion),
  },
  {
    name: "record_offer",
    description:
      "Call only when the visitor asks to search after sign-off. Record one compatible group per bank reply row. Use desk bank details and reported stock only: units and expiry must match the bank's last stock reply.",
    effect: "write",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: [
        "bankId",
        "bankName",
        "group",
        "unitsAvailable",
        "earliestExpiry",
        "travelMinutes",
        "updatedAt",
      ],
      properties: {
        bankId: {
          type: "string",
          minLength: 1,
          maxLength: 41,
          description: "The bank's id from website_get_desk_state.",
        },
        bankName: {
          type: "string",
          minLength: 1,
          maxLength: 80,
          description: "The bank's name from website_get_desk_state.",
        },
        group: {
          type: "string",
          minLength: 1,
          maxLength: 3,
          description: "The donor group, such as O- or AB+.",
        },
        unitsAvailable: {
          type: "integer",
          minimum: 0,
          maximum: 999,
          description: "Units of this group the bank reported.",
        },
        earliestExpiry: {
          type: "string",
          minLength: 10,
          maxLength: 40,
          description: "The earliest expiry the bank reported, such as 2026-12-27.",
        },
        travelMinutes: {
          type: "integer",
          minimum: 0,
          maximum: 1440,
          description: "The bank's travel time from website_get_desk_state.",
        },
        updatedAt: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description:
            "When the bank last updated this stock, ISO 8601 date-time as the bank gave it.",
        },
      },
    },
    // Units and expiry must match the bank's last stock reply in this tab.
    execute: (args) => desk.recordReportedOffer(args),
  },
  {
    name: "rank_offers",
    description:
      "Rank recorded offers by code after recording. Explain top reasons and exclusions.",
    effect: "read",
    inputSchema: NO_ARGS,
    execute: () => desk.rankOffers(),
  },
  {
    name: "prepare_hold",
    description:
      'Required before contacting a bank about a hold. purpose "reserve": code checks the request is signed off, the bank can cover the remaining request or its split allocation and the units fit, then gives the exact text for the bank. purpose "status": the text to ask about this request\'s hold. Send result.request unchanged to result.tool. Changes nothing; a refusal says why.',
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["purpose"],
      properties: {
        bankId: { type: "string", enum: BANKS.map((b) => b.id) },
        purpose: {
          type: "string",
          enum: ["reserve", "status"],
          description: "reserve to place a hold, status to check the hold already placed.",
        },
        units: {
          type: "integer",
          minimum: 1,
          maximum: MAX_UNITS,
          description: "Units to reserve, only if the coordinator named a number.",
        },
        group: {
          type: "string",
          minLength: 1,
          maxLength: 40,
          description: "The donor group, only if the coordinator named one.",
        },
      },
    },
    execute: (args) => {
      const board = comparison.board.getState().value;
      if (board && args.purpose === "reserve") {
        if (board.limited || Object.values(board.responses).some((r) => r.status === "waiting"))
          return { ok: false, reason: "Wait for the comparison to finish or ask banks again." };
        return desk.prepareHold(args, comparisonRank(board, new Date()));
      }
      return desk.prepareHold(args);
    },
  },
];

/** The names the manifest lists in actions.agentTools. */
export const AGENT_TOOLS = ACTIONS.map((a) => a.name);

/** The runtime calls this export with its action registry. */
export function registerActions(actions: ActionRegistryLike): void {
  for (const definition of ACTIONS) actions.register(definition);
}

function comparisonAnswers() {
  const state = comparison.board.getState().value;
  const { holds, uncertain } = desk.getSnapshot();
  if (uncertain)
    return {
      answers: {
        ...conversation.brief().answers,
        next: "Check hold status before reserving again.",
      },
    };
  if (!state || state.limited) return {};
  const message = summary(state, chatActivity.getState().hinglish);
  const brief = conversation.brief();
  return {
    summary: message,
    answers: {
      ...brief.answers,
      why: message,
      status: holds.length ? brief.answers.status + "\n\n" + message : message,
      next: message,
    },
  };
}
