import { BLOOD_GROUPS, MAX_UNITS, formatGroup } from "@bb/blood-rules";
import type { BankApi } from "../bank/api.js";
import type { ActionDefinition } from "./stock-action.js";

/*
 * The hold actions this bank shares with Blood Bridge through its bridge. Only Blood
 * Bridge's exact origin may call them, never "*". They take only group, units, needed-by
 * and Blood Bridge's request reference: never patient details.
 */

export interface HoldActionOptions {
  api: BankApi;
  callers: string[];
  siteName: string;
  accent: string;
  shortName: string;
}

export function requestHoldAction(options: HoldActionOptions): ActionDefinition {
  const { shortName } = options;
  return {
    name: "request_hold",
    description: `Ask ${shortName} to hold red cell units for a hospital request, in one call, only when the hospital desk asks. Give the group, units, needed-by and the desk's request reference exactly as its message says. Never ask for or send patient details. ${shortName}'s code checks the stock first and returns ok false with its reason if it can't hold them. Otherwise a window opens on ${shortName}'s site, where the coordinator checks the hold and confirms it. It returns once they confirm or cancel: with ok true, a pending hold is saved and the window has closed. Returns the hold reference and status pending: ${shortName} staff approve it before any units leave stock.`,
    effect: "write",
    availability: "bridge",
    callerOrigins: [...options.callers],
    // The window shows the hold and asks to confirm, so the bridge's generic dialog of the
    // raw arguments is not needed.
    confirmsInWindow: true,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["group", "units", "neededBy", "requestRef"],
      properties: {
        additional: {
          type: "array",
          minItems: 1,
          maxItems: 7,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["group", "units"],
            properties: {
              group: { type: "string", enum: [...BLOOD_GROUPS] },
              units: { type: "integer", minimum: 1, maximum: MAX_UNITS },
            },
          },
        },
        group: {
          type: "string",
          enum: [...BLOOD_GROUPS],
          description: "The red cell group to hold, such as O-.",
        },
        units: {
          type: "integer",
          minimum: 1,
          maximum: MAX_UNITS,
          description: "How many units to hold.",
        },
        neededBy: {
          type: "string",
          minLength: 20,
          maxLength: 40,
          description:
            "When the units are needed: ISO 8601 date-time with offset, as the desk sent it.",
        },
        requestRef: {
          type: "string",
          minLength: 9,
          maxLength: 9,
          description: "The hospital desk's request reference, such as BB-4M8XQ2.",
        },
      },
    },
    execute: async (args, context) => {
      // Only the window needs this chunk: the hidden read frames never load it.
      const { startHoldWindow } = await import("./write-window.js");
      return startHoldWindow(args as never, context, {
        api: options.api,
        siteName: options.siteName,
        accent: options.accent,
        shortName: options.shortName,
      });
    },
  };
}

const unitsText = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

/** A read of one hold's status, by its reference. Shares nothing about other holds. */
export function holdStatusAction(
  options: Pick<HoldActionOptions, "api" | "callers" | "shortName"> & { holdPrefix: string },
): ActionDefinition {
  const { shortName } = options;
  return {
    name: "get_hold_status",
    description: `Read the status of one ${shortName} hold by its reference, such as ${options.holdPrefix}-7K2Q9D: pending (waiting for ${shortName} staff), approved (units taken from stock for the request), rejected (with staff's reason) or expired. Changes nothing.`,
    effect: "read",
    availability: "bridge",
    callerOrigins: [...options.callers],
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["reference"],
      properties: {
        reference: {
          type: "string",
          minLength: 9,
          maxLength: options.holdPrefix.length + 7,
          description: `The ${shortName} hold reference, such as ${options.holdPrefix}-7K2Q9D.`,
        },
      },
    },
    execute: async (args) => {
      const found = await options.api.hold(String(args.reference));
      if (!found.ok) {
        if (
          /^BB-[A-Z0-9]{6}$/.test(String(args.reference)) &&
          found.reason === "No hold for request " + args.reference + "."
        )
          return {
            ok: false,
            missing: true,
            requestRef: args.reference,
            reason: "No hold was saved. Ask banks again.",
          };
        return found;
      }
      const { hold } = found;
      if (hold.additional) {
        const lines = [hold, ...hold.additional].map(({ group, units, status, reference }) => ({
          group,
          units,
          status,
          reference,
        }));
        const status = lines.some((l) => l.status === "pending")
          ? "pending"
          : lines.some((l) => l.status === "approved")
            ? "approved"
            : lines.some((l) => l.status === "rejected")
              ? "rejected"
              : "expired";
        return {
          ok: true,
          reference: hold.reference,
          requestRef: hold.requestRef,
          createdAt: hold.createdAt,
          status,
          group: hold.group,
          units: lines.reduce((n, l) => n + l.units, 0),
          neededBy: hold.neededBy,
          lines,
          summary: lines
            .map(
              (l) =>
                `${l.reference}: ${unitsText(l.units)} of ${formatGroup(l.group)} ${l.status}.`,
            )
            .join(" "),
        };
      }
      const what = `${unitsText(hold.units)} of ${formatGroup(hold.group)}`;
      const summary = {
        pending: `Hold ${hold.reference} for ${what} is waiting for ${shortName} staff to approve it.`,
        approved: `${shortName} staff approved hold ${hold.reference}: ${what} ${hold.units === 1 ? "is" : "are"} reserved for request ${hold.requestRef}.`,
        rejected: `${shortName} staff rejected hold ${hold.reference} for ${what}: ${hold.reason ?? "no reason given"}`,
        expired: `Hold ${hold.reference} for ${what} expired: ${hold.reason ?? "no staff decision in time."}`,
      }[hold.status];
      return {
        ok: true,
        reference: hold.reference,
        requestRef: hold.requestRef,
        createdAt: hold.createdAt,
        status: hold.status,
        group: hold.group,
        units: hold.units,
        neededBy: hold.neededBy,
        reason: hold.reason,
        decidedAt: hold.decidedAt,
        summary,
      };
    },
  };
}
