import { waitMessage } from "./limits.js";
import { isCompatible, MAX_UNITS, formatGroup, type BloodGroup } from "@bb/blood-rules";
import { BloodGroupSchema, IsoDateSchema, IsoDateTimeSchema, describeIssues } from "@bb/schemas";
import type { BankSite } from "@bb/schemas";
import desk from "../../../sites/blood-bridge.json";
import { z } from "zod";
import type { D1Database } from "./d1.js";
import type {
  ApiBank,
  ApiHold,
  ApiHoldCheck,
  ApiHoldList,
  ApiStock,
  ApiStockRow,
  HoldStatus,
} from "./types.js";

/*
 * Northgate's stock and holds in D1 (docs/plan-m2.md, "Data model"). Every query is
 * parameterised. Stock never goes below zero: approval takes units in one transaction
 * that first checks the stock still covers the hold. Only approval takes units.
 *
 * Seed rows keep their relative offsets from sites/northgate.json and are read relative
 * to now, as the milestone 1 page did, until staff change them ("pinned").
 */

/** A pending hold expires this long after it was placed. */
export const HOLD_TTL_MINUTES = 60;

/** A refusal, with the HTTP status the API answers it with. */
export interface Refused {
  ok: false;
  reason: string;
  status: 400 | 404 | 409 | 429;
  field?: string;
}

const refuse = (status: Refused["status"], reason: string, field?: string): Refused => ({
  ok: false,
  reason,
  status,
  ...(field ? { field } : {}),
});

interface StockDbRow {
  blood_group: BloodGroup;
  position: number;
  units: number;
  earliest_expiry: string | null;
  updated_at: string;
  serial: number;
  pinned: number;
  seed_minutes_ago: number;
  seed_expires_in_days: number;
}

interface HoldDbRow {
  parent_reference: string | null;
  reference: string;
  request_ref: string;
  blood_group: BloodGroup;
  units: number;
  needed_by: string;
  caller_origin: string;
  status: HoldStatus;
  reason: string | null;
  unit_ids: string;
  created_at: string;
  decided_at: string | null;
  decision_id: string | null;
}

export const REQUEST_REF = /^BB-[A-Z0-9]{6}$/;

/** What Blood Bridge sends for a hold: never patient details. */
export const HoldRequestSchema = z.strictObject({
  additional: z
    .array(z.strictObject({ group: BloodGroupSchema, units: z.int().min(1).max(MAX_UNITS) }))
    .min(1)
    .max(7)
    .optional(),
  group: BloodGroupSchema,
  units: z.int().min(1).max(MAX_UNITS),
  neededBy: IsoDateTimeSchema,
  requestRef: z
    .string()
    .regex(REQUEST_REF, "Use Blood Bridge's request reference, such as BB-4M8XQ2."),
});
export type HoldRequest = z.infer<typeof HoldRequestSchema>;

export const NewHoldSchema = HoldRequestSchema.extend({
  callerOrigin: z.string().min(1).max(200),
});

export const StockEditSchema = z.strictObject({
  units: z.int().min(0).max(999),
  earliestExpiry: IsoDateSchema.nullable().optional(),
  expectedVersion: z.int().min(1).optional(),
});

export const RejectSchema = z.strictObject({
  reason: z.string().trim().min(3, "Give a reason of at least 3 characters.").max(200),
});

const iso = (at: Date) => at.toISOString();
const day = (at: Date) => at.toISOString().slice(0, 10);

/** "O-" -> "ON", "AB+" -> "ABP": the group part of a sample unit ID. */
function groupCode(group: BloodGroup): string {
  return group.slice(0, -1) + (group.endsWith("+") ? "P" : "N");
}

export function unitIds(prefix: string, group: BloodGroup, first: number, count: number) {
  return Array.from(
    { length: count },
    (_, i) => `${prefix}-${groupCode(group)}-${String(first + i).padStart(4, "0")}`,
  );
}

/**
 * A row's update time and expiry as shown now. A row staff never touched keeps the seed's
 * offsets relative to now, so a demo opened weeks after seeding shows fresh stock that
 * has not expired. A row staff edited, or an approval changed, has its real times.
 */
function effective(row: StockDbRow, now: Date) {
  if (row.pinned)
    return {
      updatedAt: row.updated_at,
      earliestExpiry: row.units > 0 ? row.earliest_expiry : null,
    };
  return {
    updatedAt: iso(new Date(now.getTime() - row.seed_minutes_ago * 60_000)),
    earliestExpiry:
      row.units > 0 ? day(new Date(now.getTime() + row.seed_expires_in_days * 86_400_000)) : null,
  };
}

function holdOf(row: HoldDbRow): ApiHold {
  let ids: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.unit_ids);
    if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    /* An unreadable list shows no unit IDs. */
  }
  return {
    reference: row.reference,
    requestRef: row.request_ref,
    group: row.blood_group,
    units: row.units,
    neededBy: row.needed_by,
    status: row.status,
    reason: row.reason,
    unitIds: ids,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

/** "2026-12-28" -> "28 Dec", as people read it. */
const dayMonth = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

const unitsText = (n: number) => `${n} ${n === 1 ? "unit" : "units"}`;

/** A short random code from letters and digits that are not easily confused. */
export function randomCode(random: (bytes: Uint8Array) => Uint8Array, length = 6) {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(random(new Uint8Array(length)), (b) => alphabet[b % alphabet.length]).join("");
}

export interface BankDbOptions {
  db: D1Database;
  site: BankSite;
  now: (() => Date) | undefined;
  random: (bytes: Uint8Array) => Uint8Array;
}

export function createBankDb({ db, site, now: clock, random }: BankDbOptions) {
  const now = clock ?? (() => new Date());
  const bank: ApiBank = {
    id: site.id,
    name: site.name,
    address: site.address,
    travelMinutes: site.travelMinutes,
  };
  const { shortName, holdPrefix } = site;
  const holdRef = new RegExp(`^${holdPrefix}-[A-Z0-9]{6}$`);

  const audit = (at: string, event: string, reference: string | null, detail: object) =>
    db
      .prepare("INSERT INTO audit (at, event, reference, detail) VALUES (?, ?, ?, ?)")
      .bind(at, event, reference, JSON.stringify(detail));

  const stockRow = (group: BloodGroup) =>
    db.prepare("SELECT * FROM stock_live WHERE blood_group = ?").bind(group).first<StockDbRow>();

  const heldUnits = async (group: BloodGroup) => {
    const row = await db
      .prepare(
        "SELECT COALESCE(SUM(units), 0) AS held FROM holds WHERE blood_group = ? AND status = 'pending'",
      )
      .bind(group)
      .first<{ held: number }>();
    return Number(row?.held ?? 0);
  };

  const holdRow = (reference: string) =>
    db.prepare("SELECT * FROM holds WHERE reference = ?").bind(reference).first<HoldDbRow>();

  /** The request's pending or approved confirmation, if any: only these block a new one. */
  const activeLineFor = (requestRef: string) =>
    db
      .prepare(
        "SELECT * FROM holds WHERE request_ref = ? AND status IN ('pending', 'approved') ORDER BY parent_reference IS NULL DESC, rowid LIMIT 1",
      )
      .bind(requestRef)
      .first<HoldDbRow>();

  /** The request's latest confirmation, whatever its status: for status lookups. */
  const rootHoldFor = (requestRef: string) =>
    db
      .prepare(
        "SELECT * FROM holds WHERE request_ref = ? AND parent_reference IS NULL ORDER BY rowid DESC LIMIT 1",
      )
      .bind(requestRef)
      .first<HoldDbRow>();

  /** Pending holds past their time are expired when holds are next read. Pages has no Cron. */
  const expireHolds = async (at: Date) => {
    const t = iso(at);
    const cutoff = iso(new Date(at.getTime() - HOLD_TTL_MINUTES * 60_000));
    const due = "status = 'pending' AND (created_at <= ? OR needed_by <= ?)";
    await db.batch([
      db
        .prepare(
          `INSERT INTO audit (at, event, reference, detail) SELECT ?, 'hold_expired', reference, '{}' FROM holds WHERE ${due}`,
        )
        .bind(t, cutoff, t),
      db
        .prepare(
          `UPDATE holds SET status = 'expired', decided_at = ?, reason = CASE WHEN needed_by <= ? THEN ? ELSE ? END WHERE ${due}`,
        )
        .bind(
          t,
          t,
          `The needed-by time passed before ${shortName} staff decided.`,
          `${shortName} staff did not decide within ${HOLD_TTL_MINUTES} minutes.`,
          cutoff,
          t,
        ),
    ]);
  };

  const stockVersion = async () => {
    const row = await db
      .prepare("SELECT value FROM meta WHERE key = 'stock_version'")
      .first<{ value: number }>();
    return Number(row?.value ?? 1);
  };

  async function readStock(): Promise<ApiStock> {
    const at = now();
    await expireHolds(at);
    const [rows, held, version, edits] = await Promise.all([
      db.prepare("SELECT * FROM stock_live ORDER BY position").all<StockDbRow>(),
      db
        .prepare(
          "SELECT blood_group, SUM(units) AS held FROM holds WHERE status = 'pending' GROUP BY blood_group",
        )
        .all<{ blood_group: BloodGroup; held: number }>(),
      stockVersion(),
      // Each group's last recorded staff edit (the stock pencil). An approval or the
      // sample's rolling ages are not edits.
      db
        .prepare(
          "SELECT json_extract(detail, '$.group') AS blood_group, MAX(at) AS at FROM audit WHERE event = 'stock_edited' GROUP BY 1",
        )
        .all<{ blood_group: BloodGroup; at: string }>(),
    ]);
    const heldBy = new Map(held.results.map((r) => [r.blood_group, Number(r.held)]));
    const editedBy = new Map(edits.results.map((r) => [r.blood_group, r.at]));
    return {
      ok: true,
      bank: { ...bank },
      stockVersion: version,
      readAt: iso(at),
      rows: rows.results.map((row): ApiStockRow => ({
        group: row.blood_group,
        units: row.units,
        ...effective(row, at),
        unitIds: unitIds(site.unitPrefix, row.blood_group, row.serial, row.units),
        held: heldBy.get(row.blood_group) ?? 0,
        editedAt: editedBy.get(row.blood_group) ?? null,
      })),
    };
  }

  async function editStock(groupParam: string, body: unknown): Promise<ApiStock | Refused> {
    const group = BloodGroupSchema.safeParse(groupParam);
    if (!group.success) return refuse(404, `${groupParam} is not a blood group on this board.`);
    const parsed = StockEditSchema.safeParse(body);
    if (!parsed.success) return refuse(400, `Not saved: ${describeIssues(parsed.error)}.`);
    const { units, earliestExpiry, expectedVersion } = parsed.data;
    const at = now();
    if (units > 0 && !earliestExpiry)
      return refuse(400, "Give the earliest expiry date for the units in stock.", "earliestExpiry");
    if (units > 0 && earliestExpiry && earliestExpiry < day(at))
      return refuse(
        400,
        "That expiry date has passed. Expired units can't be in stock.",
        "earliestExpiry",
      );
    const version = expectedVersion ?? (await stockVersion());
    const before = await stockRow(group.data);
    if (!before) return refuse(404, "This group is missing from the stock board.");
    // D1 commits the statements together, but a failed comparison changes zero rows.
    // Guard both writes with the same version and advance it last.
    const current = "EXISTS (SELECT 1 FROM meta WHERE key = 'stock_version' AND value = ?)";
    const [edit] = await db.batch([
      db
        .prepare(
          `UPDATE stock SET units = ?, earliest_expiry = ?, updated_at = ?, pinned = 1 WHERE blood_group = ? AND ${current}`,
        )
        .bind(units, units > 0 ? earliestExpiry : null, iso(at), group.data, version),
      db
        .prepare(
          `INSERT INTO audit (at, event, detail) SELECT ?, 'stock_edited', ? WHERE ${current}`,
        )
        .bind(
          iso(at),
          JSON.stringify({ group: group.data, from: before.units, to: units }),
          version,
        ),
      db
        .prepare("UPDATE meta SET value = value + 1 WHERE key = 'stock_version' AND value = ?")
        .bind(version),
    ]);
    if (!edit?.meta.changes)
      return refuse(
        409,
        `The stock changed since you opened it (version ${version}, now ${await stockVersion()}). Check the new figures and try again.`,
      );
    return readStock();
  }

  /** The site's rules for a hold, run before the window shows a form and again on save. */
  async function checkHold(body: unknown): Promise<ApiHoldCheck | Refused> {
    const parsed = HoldRequestSchema.safeParse(body);
    if (!parsed.success) return refuse(400, `Hold not checked: ${describeIssues(parsed.error)}.`);
    const request = parsed.data;
    if (request.additional) {
      const { additional, ...first } = request;
      const lines = [first, ...additional];
      if (
        new Set(lines.map((l) => l.group)).size !== lines.length ||
        lines.some((l) => !isCompatible(first.group, l.group)) ||
        lines.reduce((n, l) => n + l.units, 0) > MAX_UNITS
      )
        return refuse(400, "Use distinct compatible groups within the request limit.");
      const checks: ApiHoldCheck[] = [];
      for (const line of lines) {
        const checked = await checkHold({ ...first, ...line });
        if (!checked.ok) return checked;
        checks.push(checked);
      }
      return { ...checks[0]!, additional: checks.slice(1) };
    }
    const at = now();
    await expireHolds(at);
    const neededBy = new Date(request.neededBy);
    if (neededBy.getTime() <= at.getTime())
      return refuse(
        400,
        "The needed-by time has passed. Update the request on Blood Bridge first.",
        "neededBy",
      );
    const shown = formatGroup(request.group);
    const active = await activeLineFor(request.requestRef);
    if (active)
      return refuse(
        409,
        `Request ${request.requestRef} already has hold ${active.reference} (${active.status}). Check its status instead.`,
        "requestRef",
      );
    const row = await stockRow(request.group);
    if (!row) return refuse(404, `${shown} is not on ${site.name}'s stock board.`);
    const held = await heldUnits(request.group);
    const free = Math.max(0, row.units - held);
    const { earliestExpiry } = effective(row, at);
    if (row.units === 0)
      return refuse(409, `${site.name} has no ${shown} red cells in stock.`, "units");
    if (free < request.units)
      return refuse(
        409,
        held > 0
          ? `Not enough ${shown} at ${site.name}: ${free} of the ${unitsText(row.units)} in stock ${free === 1 ? "is" : "are"} free (${held} held for other requests), and ${request.units} ${request.units === 1 ? "was" : "were"} asked for.`
          : `Not enough ${shown} at ${site.name}: ${unitsText(row.units)} in stock, and ${request.units} ${request.units === 1 ? "was" : "were"} asked for.`,
        "units",
      );
    if (earliestExpiry && earliestExpiry < day(neededBy))
      return refuse(
        409,
        `${site.name}'s earliest ${shown} unit expires on ${dayMonth(earliestExpiry)}, before it is needed. Ask ${shortName} staff which units can be held.`,
        "neededBy",
      );
    return {
      ok: true,
      group: request.group,
      units: request.units,
      neededBy: iso(neededBy),
      requestRef: request.requestRef,
      inStock: row.units,
      held,
      free,
      earliestExpiry,
    };
  }

  async function withLines(row: HoldDbRow): Promise<ApiHold> {
    const children = await db
      .prepare("SELECT * FROM holds WHERE parent_reference = ? ORDER BY rowid")
      .bind(row.reference)
      .all<HoldDbRow>();
    return {
      ...holdOf(row),
      ...(children.results.length ? { additional: children.results.map(holdOf) } : {}),
    };
  }

  /** Save a pending hold. The same request sent again returns the first hold. */
  async function createHold(
    body: unknown,
    client: string,
  ): Promise<{ ok: true; hold: ApiHold; duplicate: boolean } | Refused> {
    const parsed = NewHoldSchema.safeParse(body);
    if (!parsed.success) return refuse(400, `Hold not saved: ${describeIssues(parsed.error)}.`);
    const { callerOrigin, ...request } = parsed.data;
    await expireHolds(now());
    const retry = async () => {
      const same = await activeLineFor(request.requestRef);
      if (
        same &&
        same.parent_reference === null &&
        same.caller_origin === callerOrigin &&
        same.status === "pending" &&
        same.blood_group === request.group &&
        same.units === request.units &&
        Date.parse(same.needed_by) === Date.parse(request.neededBy)
      ) {
        const hold = await withLines(same);
        const extra = hold.additional ?? [];
        if (
          extra.length === (request.additional?.length ?? 0) &&
          extra.every(
            (l, i) =>
              l.status === "pending" &&
              l.group === request.additional?.[i]?.group &&
              l.units === request.additional[i]?.units,
          )
        )
          return { ok: true as const, hold, duplicate: true };
      }
      return null;
    };
    const existing = await retry();
    if (existing) return existing;
    const check = await checkHold(request);
    if (!check.ok) return check.status === 409 ? ((await retry()) ?? check) : check;
    const at = iso(now());
    const reference = `${holdPrefix}-${randomCode(random)}`;
    try {
      await db.batch([
        ...[check, ...(check.additional ?? [])].flatMap((line, i) => {
          const ref = i === 0 ? reference : `${holdPrefix}-${randomCode(random)}`;
          return [
            db
              .prepare(
                "INSERT INTO holds (reference, request_ref, blood_group, units, needed_by, caller_origin, status, created_at, parent_reference) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
              )
              .bind(
                ref,
                line.requestRef,
                line.group,
                line.units,
                line.neededBy,
                callerOrigin,
                at,
                i ? reference : null,
              ),
            audit(at, "hold_requested", ref, {
              group: line.group,
              units: line.units,
              requestRef: line.requestRef,
            }),
          ];
        }),
        db
          .prepare("INSERT INTO hold_clients VALUES (?,?,?)")
          .bind(reference, client, Date.parse(at) + HOLD_TTL_MINUTES * 60000),
      ]);
    } catch (error) {
      if (/pending client limit/i.test(String(error))) {
        const first = await db
          .prepare(
            `SELECT min(until_ms) AS until FROM hold_clients c WHERE client=? AND EXISTS
        (SELECT 1 FROM holds h WHERE h.status='pending' AND COALESCE(h.parent_reference,h.reference)=c.root)`,
          )
          .bind(client)
          .first<{ until: number }>();
        return refuse(
          429,
          "Five requests are pending from this connection. Check their status or wait for a decision. " +
            waitMessage(first?.until ?? now().getTime()),
        );
      }
      // A concurrent confirmation may have claimed the request or the last units.
      const stockChanged = /stock changed during confirmation/i.test(String(error));
      if (!stockChanged && !/unique|constraint|duplicate request/i.test(String(error))) throw error;
      const winner = await retry();
      if (winner) return winner;
      return stockChanged
        ? refuse(409, "Stock changed. Ask banks again before confirming.")
        : refuse(409, `Request ${check.requestRef} already has a hold. Check its status.`);
    }
    const saved = await holdRow(reference);
    return { ok: true, hold: await withLines(saved!), duplicate: false };
  }

  async function stockEdits() {
    const { results } = await db
      .prepare(
        `SELECT at, json_extract(detail,'$.group') AS bloodGroup,
      json_extract(detail,'$.from') AS previousUnits, json_extract(detail,'$.to') AS units
      FROM audit WHERE event = 'stock_edited' ORDER BY at DESC, id DESC`,
      )
      .all<{ at: string; bloodGroup: BloodGroup; previousUnits: number | null; units: number }>();
    return { ok: true as const, edits: results };
  }

  async function listHolds(all = false): Promise<ApiHoldList> {
    await expireHolds(now());
    const [pending, recent] = await Promise.all([
      db
        .prepare("SELECT * FROM holds WHERE status = 'pending' ORDER BY created_at, reference")
        .all<HoldDbRow>(),
      db
        .prepare(
          // Include all of today's decisions in Kolkata and the last approval even on busy days.
          `SELECT * FROM holds WHERE status <> 'pending' AND (? OR
             date(decided_at, '+330 minutes') = date(?, '+330 minutes')
             OR reference IN (SELECT reference FROM holds WHERE status <> 'pending'
                              ORDER BY decided_at DESC, reference LIMIT 8)
             OR reference = (SELECT reference FROM holds WHERE status = 'approved'
                             ORDER BY decided_at DESC, reference LIMIT 1)
           ) ORDER BY decided_at DESC, reference`,
        )
        .bind(Number(all), now().toISOString())
        .all<HoldDbRow>(),
    ]);
    // The caller origin identifies a configured desk, never an individual or
    // a hospital. Do not pass arbitrary caller-supplied strings to a model.
    const staffHold = (row: HoldDbRow): ApiHold => ({
      ...holdOf(row),
      ...(Object.values(desk.origins).includes(row.caller_origin)
        ? { requestingDesk: desk.name }
        : {}),
    });
    return {
      ok: true,
      pending: pending.results.map(staffHold),
      recent: recent.results.map(staffHold),
    };
  }

  async function getHold(reference: string): Promise<{ ok: true; hold: ApiHold } | Refused> {
    if (!holdRef.test(reference))
      return refuse(400, `Use a ${shortName} hold reference, such as ${holdPrefix}-7K2Q9D.`);
    await expireHolds(now());
    const row = await holdRow(reference);
    if (!row) return refuse(404, `${site.name} has no hold ${reference}.`);
    return { ok: true, hold: await withLines(row) };
  }

  async function lookup(reference: string) {
    if (!/^BB-[A-Z0-9]{6}$/.test(reference)) return getHold(reference);
    await expireHolds(now());
    const row = await rootHoldFor(reference);
    return row
      ? { ok: true as const, hold: await withLines(row) }
      : refuse(404, "No hold for request " + reference + ".");
  }

  /** Approve a pending hold and take its units, in one transaction. */
  async function approveHold(
    reference: string,
  ): Promise<{ ok: true; hold: ApiHold; stock: ApiStock } | Refused> {
    const found = await getHold(reference);
    if (!found.ok) return found;
    const hold = found.hold;
    const decided = (line: ApiHold) =>
      refuse(
        409,
        line.status === "expired" && line.reason
          ? line.reason
          : `Hold ${reference} is already ${line.status}.`,
      );
    if (hold.status !== "pending") return decided(hold);
    const row = await stockRow(hold.group);
    const shown = formatGroup(hold.group);
    const shortage = (units: number) =>
      refuse(
        409,
        `Only ${unitsText(units)} of ${shown} ${units === 1 ? "is" : "are"} in stock, so hold ${reference} for ${hold.units} can't be approved. Edit the stock or reject the hold.`,
      );
    if (!row || row.units < hold.units) return shortage(row?.units ?? 0);
    // SQLite evaluates 'now' at the write, even if the request waited for a lock.
    // A supplied clock pins the same instant in tests.
    const t = clock ? iso(clock()) : "now";
    const timestamp = "strftime('%Y-%m-%dT%H:%M:%fZ', ?)";
    const decision = randomCode(random, 12);
    // Claim this exact range in the batch. Another approval can advance the serial
    // while leaving enough units for both holds.
    const ids = unitIds(site.unitPrefix, hold.group, row.serial, hold.units);
    const mine = "EXISTS (SELECT 1 FROM holds WHERE reference = ? AND decision_id = ?)";
    await db.batch([
      db
        .prepare(
          `UPDATE holds SET status = 'approved', decided_at = ${timestamp}, decision_id = ?, unit_ids = ?
           WHERE reference = ? AND status = 'pending'
             AND needed_by > ${timestamp}
             AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', ?, '-${HOLD_TTL_MINUTES} minutes')
             AND blood_group = ? AND units = ?
             AND EXISTS (
               SELECT 1 FROM stock_live AS stock
               WHERE stock.blood_group = holds.blood_group AND stock.units >= holds.units
                 AND serial = ?
                 AND CASE WHEN pinned = 1 THEN earliest_expiry
                          ELSE date(?, '+' || seed_expires_in_days || ' days')
                     END >= date(holds.needed_by)
             )`,
        )
        .bind(
          t,
          decision,
          JSON.stringify(ids),
          reference,
          t,
          t,
          hold.group,
          hold.units,
          row.serial,
          t,
        ),
      db
        .prepare(
          `UPDATE stock SET units = units - ?, first_serial = (first_serial + ?) % 10000,
           updated_at = (SELECT decided_at FROM holds WHERE reference = ?),
           earliest_expiry = CASE WHEN units - ? <= 0 THEN NULL WHEN pinned = 1 THEN earliest_expiry
             ELSE date((SELECT decided_at FROM holds WHERE reference = ?), '+' || seed_expires_in_days || ' days') END, pinned = 1 WHERE blood_group = ? AND units >= ? AND ${mine}`,
        )
        .bind(
          hold.units,
          hold.units,
          reference,
          hold.units,
          reference,
          hold.group,
          hold.units,
          reference,
          decision,
        ),
      db
        .prepare(`UPDATE meta SET value = value + 1 WHERE key = 'stock_version' AND ${mine}`)
        .bind(reference, decision),
      db
        .prepare(
          `INSERT INTO audit (at, event, reference, detail) SELECT decided_at, 'hold_approved', reference, ? FROM holds WHERE reference = ? AND decision_id = ?`,
        )
        .bind(JSON.stringify({ group: hold.group, units: hold.units }), reference, decision),
    ]);
    const after = await holdRow(reference);
    if (after?.decision_id !== decision) {
      const latest = await getHold(reference);
      if (!latest.ok) return latest;
      if (latest.hold.status !== "pending") return decided(latest.hold);
      const current = await stockRow(hold.group);
      if (!current || current.units < hold.units) return shortage(current?.units ?? 0);
      const expiry = effective(current, now()).earliestExpiry;
      if (!expiry) return refuse(409, `Check the expiry of the ${shown} units before approving.`);
      if (expiry < day(new Date(latest.hold.neededBy)))
        return refuse(
          409,
          `The earliest ${shown} unit expires on ${dayMonth(expiry)}, before it is needed. Check the stock before approving hold ${reference}.`,
        );
      return refuse(
        409,
        `Stock changed while approving hold ${reference}. Check the board and try again.`,
      );
    }
    return { ok: true, hold: holdOf(after), stock: await readStock() };
  }

  async function rejectHold(
    reference: string,
    body: unknown,
  ): Promise<{ ok: true; hold: ApiHold } | Refused> {
    const parsed = RejectSchema.safeParse(body);
    if (!parsed.success) return refuse(400, parsed.error.issues[0]!.message, "reason");
    const found = await getHold(reference);
    if (!found.ok) return found;
    if (found.hold.status !== "pending")
      return refuse(409, `Hold ${reference} is already ${found.hold.status}.`);
    const t = iso(now());
    const [update] = await db.batch([
      db
        .prepare(
          "UPDATE holds SET status = 'rejected', reason = ?, decided_at = ? WHERE reference = ? AND status = 'pending'",
        )
        .bind(parsed.data.reason, t, reference),
      db
        .prepare(
          "INSERT INTO audit (at, event, reference, detail) SELECT ?, 'hold_rejected', ?, '{}' WHERE EXISTS (SELECT 1 FROM holds WHERE reference = ? AND status = 'rejected' AND decided_at = ?)",
        )
        .bind(t, reference, reference, t),
    ]);
    if (!update?.meta.changes)
      return refuse(409, `Hold ${reference} was decided at the same time. Check the board.`);
    const after = await holdRow(reference);
    return { ok: true, hold: holdOf(after!) };
  }

  return {
    readStock,
    editStock,
    checkHold,
    createHold,
    stockEdits,
    listHolds,
    getHold,
    lookup,
    approveHold,
    rejectHold,
  };
}

export type BankDb = ReturnType<typeof createBankDb>;
