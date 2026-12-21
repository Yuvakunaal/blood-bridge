import { STALE_AFTER_MINUTES } from "@bb/blood-rules";
import { BankSiteSchema } from "@bb/schemas";
import { beforeEach, describe, expect, it } from "vitest";
import northgate from "../../../sites/northgate.json";
import { createApp } from "../server/app.js";
import type { ApiHold, ApiHoldList, ApiStock } from "../server/types.js";
import { SqliteD1, migratedDb } from "./sqlite-d1.js";

/*
 * Northgate's API on a real SQLite database with the real migrations: stock that never
 * goes below zero, holds that only staff approval turns into a cut in stock, and refusals
 * that say what to do next.
 */

const site = BankSiteSchema.parse(northgate);
const ORIGIN = "http://localhost:8081";
const START = new Date("2026-12-18T06:30:00Z"); // 12:00 in Sundarpur

let clock: Date;
let db: SqliteD1;
let seq: number;
let app: ReturnType<typeof createApp>;

beforeEach(() => {
  clock = new Date(START);
  db = migratedDb(START);
  seq = 0;
  // Deterministic references: NGH-AAAAAB, NGH-AAAAAC, ...
  app = createApp({
    site,
    now: () => new Date(clock),
    random: (bytes) => {
      seq++;
      bytes.fill(0);
      bytes[bytes.length - 1] = seq;
      return bytes;
    },
  });
});

const minutes = (n: number) => (clock = new Date(clock.getTime() + n * 60_000));

async function call(method: string, path: string, body?: unknown, origin = ORIGIN) {
  const response = await app.request(
    `${ORIGIN}/api${path}`,
    {
      method,
      headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    { NORTHGATE_DB: db },
  );
  // Refusals answer 200 with ok false; X-Refusal-Status says which kind.
  const refusal = response.headers.get("x-refusal-status");
  expect(refusal === null || response.status === 200).toBe(true);
  return {
    status: refusal ? Number(refusal) : response.status,
    body: (await response.json()) as never,
    response,
  };
}

const stock = async () => (await call("GET", "/stock")).body as ApiStock;
const row = async (group: string) => (await stock()).rows.find((r) => r.group === group)!;

const inHours = (h: number) => new Date(clock.getTime() + h * 3_600_000).toISOString();
const request = (extra: Record<string, unknown> = {}) => ({
  group: "O-",
  units: 2,
  neededBy: inHours(3),
  requestRef: "BB-4M8XQ2",
  ...extra,
});
const place = (extra: Record<string, unknown> = {}) =>
  call("POST", "/holds", { ...request(extra), callerOrigin: "http://127.0.0.1:8090" });

// Commit a competing request after validation and before the selected batch starts.
function beforeBatch(size: number, compete: () => Promise<void>) {
  const batch = db.batch.bind(db);
  db.batch = async (statements) => {
    if (statements.length === size) {
      db.batch = batch;
      await compete();
    }
    return batch(statements);
  };
}

describe("stock", () => {
  it("reads the seed from sites/northgate.json, relative to now", async () => {
    const s = await stock();
    expect(s.stockVersion).toBe(1);
    expect(s.bank).toEqual({
      id: "northgate",
      name: "Northgate Blood Centre",
      address: site.address,
      travelMinutes: 35,
    });
    expect(s.rows.map((r) => r.group)).toEqual(["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"]);
    const o = s.rows[0]!;
    expect(o).toMatchObject({
      units: 6,
      earliestExpiry: "2026-12-27",
      updatedAt: "2026-12-18T06:26:00.000Z",
      held: 0,
    });
    expect(o.unitIds).toEqual([
      "NGB-ON-4000",
      "NGB-ON-4001",
      "NGB-ON-4002",
      "NGB-ON-4003",
      "NGB-ON-4004",
      "NGB-ON-4005",
    ]);
    // A visitor weeks later still sees fresh seed stock that has not expired.
    minutes(30 * 24 * 60);
    expect(await row("O-")).toMatchObject({
      earliestExpiry: "2027-01-26",
      updatedAt: new Date(clock.getTime() - 4 * 60_000).toISOString(),
    });
    // So no untouched row ever looks out of date (blood-rules: over 60 minutes).
    for (const r of (await stock()).rows)
      expect(clock.getTime() - Date.parse(r.updatedAt)).toBeLessThanOrEqual(
        STALE_AFTER_MINUTES * 60_000,
      );
  });

  it("a row staff edited keeps its real time while untouched rows stay fresh", async () => {
    await call("PUT", "/stock/O+", { units: 12, earliestExpiry: "2026-12-30" });
    minutes(30 * 24 * 60);
    const s = await stock();
    expect(s.rows.find((r) => r.group === "O+")!.updatedAt).toBe(START.toISOString());
    expect(s.rows.find((r) => r.group === "O-")!.updatedAt).toBe(
      new Date(clock.getTime() - 4 * 60_000).toISOString(),
    );
  });

  it("saves a staff edit, fixes its times and moves the stock version", async () => {
    const saved = await call("PUT", "/stock/O-", {
      units: 9,
      earliestExpiry: "2026-12-24",
      expectedVersion: 1,
    });
    expect(saved.status).toBe(200);
    const body = saved.body as ApiStock;
    expect(body.stockVersion).toBe(2);
    expect(body.rows[0]).toMatchObject({
      units: 9,
      earliestExpiry: "2026-12-24",
      updatedAt: START.toISOString(),
    });
    minutes(90);
    expect((await row("O-")).updatedAt).toBe(START.toISOString());
    // AB+ written as a URL path segment.
    expect((await call("PUT", "/stock/AB%2B", { units: 0 })).status).toBe(200);
    expect(await row("AB+")).toMatchObject({ units: 0, earliestExpiry: null, unitIds: [] });
  });

  it.each(["edit", "approval"])("rejects a stale edit racing another %s", async (winner) => {
    const edit = (units: number) =>
      call("PUT", "/stock/O-", { units, earliestExpiry: "2026-12-24", expectedVersion: 1 });
    if (winner === "approval") await place();
    beforeBatch(3, async () => {
      const result =
        winner === "edit" ? await edit(8) : await call("POST", "/holds/NGH-AAAAAB/approve");
      expect(result.status).toBe(200);
    });
    expect(await edit(3)).toMatchObject({
      status: 409,
      body: { reason: expect.stringContaining("version 1, now 2") },
    });
    expect((await stock()).stockVersion).toBe(2);
    const remaining = await row("O-");
    expect(remaining.units).toBe(winner === "edit" ? 8 : 4);
    expect(remaining.unitIds[0]).toBe(winner === "edit" ? "NGB-ON-4000" : "NGB-ON-4002");
    const edits = db.sqlite.prepare("SELECT detail FROM audit WHERE event = 'stock_edited'").all();
    expect(edits).toEqual(
      winner === "edit" ? [{ detail: JSON.stringify({ group: "O-", from: 6, to: 8 }) }] : [],
    );
  });

  it("refuses edits that would put wrong figures on the board", async () => {
    expect(await call("PUT", "/stock/O-", { units: 3 })).toMatchObject({
      status: 400,
      body: { ok: false, field: "earliestExpiry" },
    });
    expect(
      (await call("PUT", "/stock/O-", { units: 3, earliestExpiry: "2026-12-01" })).body,
    ).toMatchObject({ reason: "That expiry date has passed. Expired units can't be in stock." });
    expect((await call("PUT", "/stock/O-", { units: -1, earliestExpiry: null })).status).toBe(400);
    expect((await call("PUT", "/stock/C%2B", { units: 1 })).status).toBe(404);
    const stale = await call("PUT", "/stock/O-", {
      units: 3,
      earliestExpiry: "2026-12-24",
      expectedVersion: 7,
    });
    expect(stale.status).toBe(409);
    expect((await row("O-")).units).toBe(6);
  });

  it("refuses writes from any other origin and sends no CORS header", async () => {
    const other = await call("PUT", "/stock/O-", { units: 0 }, "https://evil.example");
    expect(other.status).toBe(403);
    expect((await row("O-")).units).toBe(6);
    const read = await call("GET", "/stock");
    expect(read.response.headers.get("access-control-allow-origin")).toBeNull();
    expect(read.response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("holds", () => {
  it("checks a hold without saving anything", async () => {
    const checked = await call("POST", "/holds/check", request());
    expect(checked.body).toEqual({
      ok: true,
      group: "O-",
      units: 2,
      neededBy: inHours(3),
      requestRef: "BB-4M8XQ2",
      inStock: 6,
      held: 0,
      free: 6,
      earliestExpiry: "2026-12-27",
    });
    expect(((await call("GET", "/holds")).body as ApiHoldList).pending).toEqual([]);
  });

  it("saves a pending hold that holds units but leaves stock alone", async () => {
    const placed = await place();
    expect(placed.status).toBe(201);
    const hold = (placed.body as { hold: ApiHold }).hold;
    expect(hold).toMatchObject({
      reference: "NGH-AAAAAB",
      requestRef: "BB-4M8XQ2",
      group: "O-",
      units: 2,
      status: "pending",
      reason: null,
      unitIds: [],
    });
    expect(await row("O-")).toMatchObject({ units: 6, held: 2 });
    expect(((await call("GET", "/holds")).body as ApiHoldList).pending).toHaveLength(1);
    expect(((await call("GET", "/holds/NGH-AAAAAB")).body as { hold: ApiHold }).hold.status).toBe(
      "pending",
    );
  });

  it("returns the first hold when the same request is sent again, and refuses a different one", async () => {
    await place();
    const again = await place();
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ duplicate: true, hold: { reference: "NGH-AAAAAB" } });
    const changed = await place({ units: 3 });
    expect(changed.status).toBe(409);
    expect(changed.body).toMatchObject({
      reason: "Request BB-4M8XQ2 already has hold NGH-AAAAAB (pending). Check its status instead.",
    });
  });

  it("refuses with a reason when stock is short, counting other pending holds", async () => {
    const short = await place({ units: 7 });
    expect(short.status).toBe(409);
    expect(short.body).toEqual({
      ok: false,
      field: "units",
      reason: "Not enough O− at Northgate Blood Centre: 6 units in stock, and 7 were asked for.",
    });
    await place({ units: 4 });
    const second = await place({ units: 3, requestRef: "BB-7K2Q9D" });
    expect(second.body).toMatchObject({
      reason:
        "Not enough O− at Northgate Blood Centre: 2 of the 6 units in stock are free (4 held for other requests), and 3 were asked for.",
    });
    expect((await place({ units: 1, group: "AB-", requestRef: "BB-7K2Q9E" })).status).toBe(201);
    await call("PUT", "/stock/A-", { units: 0 });
    expect((await place({ group: "A-", requestRef: "BB-7K2Q9F" })).body).toMatchObject({
      reason: "Northgate Blood Centre has no A− red cells in stock.",
    });
  });

  it("refuses a past needed-by time, a bad reference and any extra field", async () => {
    expect(await place({ neededBy: inHours(-1) })).toMatchObject({
      status: 400,
      body: { field: "neededBy" },
    });
    expect((await place({ requestRef: "4M8XQ2" })).status).toBe(400);
    expect((await place({ units: 11 })).status).toBe(400);
    expect((await place({ patientName: "Asha" })).status).toBe(400);
    expect((await call("POST", "/holds", request())).status).toBe(400); // no callerOrigin
  });

  it("refuses units that expire before they are needed", async () => {
    const late = await place({ group: "B-", neededBy: inHours(24 * 5) });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({
      field: "neededBy",
      reason:
        "Northgate Blood Centre's earliest B− unit expires on 22 Dec, before it is needed. Ask Northgate staff which units can be held.",
    });
  });
});

describe("staff decisions", () => {
  it("approval takes the units in one step and releases their IDs to the hold", async () => {
    await place();
    const approved = await call("POST", "/holds/NGH-AAAAAB/approve");
    expect(approved.status).toBe(200);
    const body = approved.body as { hold: ApiHold; stock: ApiStock };
    expect(body.hold).toMatchObject({
      status: "approved",
      unitIds: ["NGB-ON-4000", "NGB-ON-4001"],
      decidedAt: START.toISOString(),
    });
    expect(body.stock.stockVersion).toBe(2);
    expect(body.stock.rows[0]).toMatchObject({
      units: 4,
      held: 0,
      earliestExpiry: "2026-12-27",
      updatedAt: START.toISOString(),
      unitIds: ["NGB-ON-4002", "NGB-ON-4003", "NGB-ON-4004", "NGB-ON-4005"],
    });
    expect(await call("POST", "/holds/NGH-AAAAAB/approve")).toMatchObject({
      status: 409,
      body: { reason: "Hold NGH-AAAAAB is already approved." },
    });
    expect((await row("O-")).units).toBe(4);
    const audit = db.sqlite
      .prepare("SELECT event FROM audit WHERE event != 'write_request' ORDER BY id")
      .all();
    expect(audit.map((a) => a.event)).toEqual(["hold_requested", "hold_approved"]);
  });

  const approve = (ref: string) => call("POST", `/holds/${ref}/approve`);

  // Let the competing decision commit after the first reader has chosen its IDs.
  function approveBeforeCommit(reference: string) {
    const batch = db.batch.bind(db);
    db.batch = async (statements) => {
      if (statements.length === 4) {
        db.batch = batch;
        expect(await approve(reference)).toMatchObject({
          status: 200,
          body: { hold: { unitIds: ["NGB-ON-4000", "NGB-ON-4001"] } },
        });
      }
      return batch(statements);
    };
  }

  it.each([
    ["another hold with stock left", false, false],
    ["the same hold", true, false],
    ["another hold taking the last units", false, true],
  ] as const)("refuses a stale approval racing %s", async (_, same, last) => {
    await place();
    if (!same) await place({ requestRef: "BB-4M8XQ3" });
    if (last) await call("PUT", "/stock/O-", { units: 2, earliestExpiry: "2026-12-27" });
    const loser = same ? "NGH-AAAAAB" : "NGH-AAAAAC";
    approveBeforeCommit("NGH-AAAAAB");
    expect((await approve(loser)).status).toBe(409);
    expect(await row("O-")).toMatchObject({ units: last ? 0 : 4, held: same ? 0 : 2 });
    expect((await stock()).stockVersion).toBe(last ? 3 : 2);
    expect(
      db.sqlite.prepare("SELECT first_serial FROM stock WHERE blood_group = 'O-'").get(),
    ).toEqual({ first_serial: 4002 });
    expect(
      db.sqlite.prepare("SELECT reference FROM audit WHERE event = 'hold_approved'").all(),
    ).toEqual([{ reference: "NGH-AAAAAB" }]);
    if (same) return;
    expect((await call("GET", `/holds/${loser}`)).body).toMatchObject({
      hold: { status: "pending", unitIds: [], decidedAt: null },
    });
    if (last) {
      expect((await approve(loser)).status).toBe(409);
      await call("PUT", "/stock/O-", { units: 2, earliestExpiry: "2026-12-27" });
    }
    expect(await approve(loser)).toMatchObject({
      status: 200,
      body: { hold: { unitIds: ["NGB-ON-4002", "NGB-ON-4003"] } },
    });
  });

  it.each(["before", "during"])(
    "refuses stock expiring too early when edited %s approval",
    async (timing) => {
      await place({ neededBy: inHours(48) });
      const edit = async () => {
        expect(
          (await call("PUT", "/stock/O-", { units: 6, earliestExpiry: "2026-12-19" })).status,
        ).toBe(200);
      };
      if (timing === "before") await edit();
      else beforeBatch(4, edit);
      expect(await approve("NGH-AAAAAB")).toMatchObject({
        status: 409,
        body: { reason: expect.stringMatching(/expires on 19 Dec.*before/i) },
      });
      expect((await stock()).stockVersion).toBe(2);
      expect(await row("O-")).toMatchObject({ units: 6, held: 2 });
      expect((await row("O-")).unitIds[0]).toBe("NGB-ON-4000");
      expect(db.sqlite.prepare("SELECT status, decision_id, unit_ids FROM holds").get()).toEqual({
        status: "pending",
        decision_id: null,
        unit_ids: "[]",
      });
      expect(db.sqlite.prepare("SELECT id FROM audit WHERE event = 'hold_approved'").all()).toEqual(
        [],
      );
      await call("PUT", "/stock/O-", { units: 6, earliestExpiry: "2026-12-20" });
      expect(await approve("NGH-AAAAAB")).toMatchObject({
        status: 200,
        body: { hold: { unitIds: ["NGB-ON-4000", "NGB-ON-4001"] } },
      });
    },
  );

  it.each(["deadline", "timeout"])("checks the exact %s inside the decision", async (boundary) => {
    await place();
    beforeBatch(4, async () => {
      // Move the stored boundary to the fixed clock after the initial expiry sweep.
      if (boundary === "deadline")
        db.sqlite.prepare("UPDATE holds SET needed_by = ?").run(inHours(0));
      else db.sqlite.prepare("UPDATE holds SET created_at = ?").run(inHours(-1));
    });
    expect(await approve("NGH-AAAAAB")).toMatchObject({
      status: 409,
      body: {
        reason: expect.stringContaining(boundary === "deadline" ? "needed-by" : "60 minutes"),
      },
    });
    expect((await stock()).stockVersion).toBe(1);
    expect((await row("O-")).units).toBe(6);
    expect((await row("O-")).unitIds[0]).toBe("NGB-ON-4000");
  });

  it("never approves past the stock: units can't go below zero", async () => {
    await place({ units: 4 });
    await call("PUT", "/stock/O-", { units: 2, earliestExpiry: "2026-12-27" });
    const refused = await call("POST", "/holds/NGH-AAAAAB/approve");
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      reason:
        "Only 2 units of O− are in stock, so hold NGH-AAAAAB for 4 can't be approved. Edit the stock or reject the hold.",
    });
    expect(await row("O-")).toMatchObject({ units: 2, held: 4 });
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM stock WHERE units < 0").get()).toEqual({
      n: 0,
    });
  });

  it("checks the stock again inside the approval transaction", async () => {
    await place({ units: 4 });
    // Stock drops after the approval read it but before its transaction runs.
    const batch = db.batch.bind(db);
    db.batch = async (statements) => {
      // The approval's batch has four statements; the hold expiry before it has two.
      if (statements.length === 4) {
        db.batch = batch;
        db.sqlite.exec("UPDATE stock SET units = 3 WHERE blood_group = 'O-'");
      }
      return batch(statements);
    };
    const refused = await call("POST", "/holds/NGH-AAAAAB/approve");
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      reason:
        "Only 3 units of O− are in stock, so hold NGH-AAAAAB for 4 can't be approved. Edit the stock or reject the hold.",
    });
    expect(await row("O-")).toMatchObject({ units: 3, held: 4 });
    expect((await stock()).stockVersion).toBe(1);
  });

  it("rejection needs a reason, frees the units and leaves stock alone", async () => {
    await place();
    expect(await call("POST", "/holds/NGH-AAAAAB/reject", { reason: "" })).toMatchObject({
      status: 400,
      body: { field: "reason" },
    });
    const rejected = await call("POST", "/holds/NGH-AAAAAB/reject", {
      reason: "Units reserved for theatre.",
    });
    expect((rejected.body as { hold: ApiHold }).hold).toMatchObject({
      status: "rejected",
      reason: "Units reserved for theatre.",
    });
    expect(await row("O-")).toMatchObject({ units: 6, held: 0 });
    expect((await call("POST", "/holds/NGH-AAAAAB/approve")).status).toBe(409);
    expect((await call("GET", "/holds/BB-4M8XQ2")).body).toMatchObject({
      hold: { reference: "NGH-AAAAAB", status: "rejected" },
    });
    expect((await call("GET", "/holds/BB-999999")).status).toBe(404);
    // After a rejection the same request can be held again, and the lookup shows the new one.
    const again = await place();
    expect(again.status).toBe(201);
    expect((await call("GET", "/holds/BB-4M8XQ2")).body).toMatchObject({
      hold: { reference: (again.body as { hold: ApiHold }).hold.reference, status: "pending" },
    });
  });

  it("expires a pending hold after 60 minutes or once its needed-by time passes", async () => {
    await place();
    await place({ requestRef: "BB-7K2Q9D", neededBy: inHours(0.5) });
    minutes(31);
    let list = (await call("GET", "/holds")).body as ApiHoldList;
    expect(list.pending.map((h) => h.reference)).toEqual(["NGH-AAAAAB"]);
    expect(list.recent[0]).toMatchObject({
      reference: "NGH-AAAAAC",
      status: "expired",
      reason: "The needed-by time passed before Northgate staff decided.",
    });
    minutes(30);
    list = (await call("GET", "/holds")).body as ApiHoldList;
    expect(list.pending).toEqual([]);
    expect(list.recent[0]).toMatchObject({
      reference: "NGH-AAAAAB",
      status: "expired",
      reason: "Northgate staff did not decide within 60 minutes.",
    });
    expect((await row("O-")).held).toBe(0);
    // After an expiry the same request can be held again.
    expect((await place()).status).toBe(201);
  });

  it("says plainly when a hold does not exist", async () => {
    expect((await call("GET", "/holds/NGH-ZZZZZZ")).body).toEqual({
      ok: false,
      reason: "Northgate Blood Centre has no hold NGH-ZZZZZZ.",
    });
    expect((await call("GET", "/holds/hold-1")).status).toBe(400);
    expect((await call("POST", "/holds/NGH-ZZZZZZ/approve")).status).toBe(404);
  });
});

describe("setup problems", () => {
  it("names the missing binding or migrations", async () => {
    const response = await app.request(`${ORIGIN}/api/stock`, {}, {});
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      reason:
        "Northgate's database is not connected. Bind the D1 database northgate-blood-centre as NORTHGATE_DB.",
    });
    const empty = await app.request(`${ORIGIN}/api/stock`, {}, { NORTHGATE_DB: new SqliteD1() });
    expect(empty.status).toBe(503);
    expect((await app.request(`${ORIGIN}/api/nothing`, {}, { NORTHGATE_DB: db })).status).toBe(404);
  });
});
it("checks every group before saving and approves each line independently", async () => {
  expect((await place({ group: "B-", additional: [{ group: "A-", units: 1 }] })).status).toBe(400);
  expect((await place({ group: "B-", additional: [{ group: "O-", units: 7 }] })).status).toBe(409);
  expect(((await call("GET", "/holds")).body as ApiHoldList).pending).toHaveLength(0);
  const { hold } = (await place({ group: "B-", additional: [{ group: "O-", units: 1 }] })).body as {
    hold: ApiHold;
  };
  await call("POST", "/holds/" + hold.reference + "/approve");
  expect((await row("B-")).units).toBe(0);
  expect((await row("O-")).units).toBe(6);
  await call("POST", "/holds/" + hold.additional![0]!.reference + "/approve");
  expect((await row("O-")).units).toBe(5);
});

it("keeps today's decisions and the last approval beyond the recent eight", async () => {
  await place();
  await call("POST", "/holds/NGH-AAAAAB/approve");
  for (let i = 0; i < 9; i++) {
    minutes(1);
    const { hold } = (await place({ requestRef: "BB-7K2Q9" + i })).body as { hold: ApiHold };
    await call("POST", `/holds/${hold.reference}/reject`, { reason: "Stock under review." });
  }
  const decisions = async () => ((await call("GET", "/holds")).body as ApiHoldList).recent;
  expect(await decisions()).toHaveLength(10);
  minutes(720);
  expect(await decisions()).toHaveLength(9);
  expect((await decisions()).at(-1)?.status).toBe("approved");
});

it("reports only configured desk names, including after a decision", async () => {
  await place();
  const first = (await call("GET", "/holds?history=all")).body as ApiHoldList;
  expect(first.pending[0]?.requestingDesk).toBe("Blood Bridge");
  await call("POST", "/holds/" + first.pending[0]!.reference + "/approve");
  await call("POST", "/holds", {
    ...request({ requestRef: "BB-AAAAAC" }),
    callerOrigin: "unknown.example",
  });
  const next = (await call("GET", "/holds?history=all")).body as ApiHoldList;
  expect(next.recent[0]?.requestingDesk).toBe("Blood Bridge");
  expect(next.pending).toHaveLength(1);
  expect(next.pending[0]?.requestingDesk).toBeUndefined();
  expect(JSON.stringify(next)).not.toContain("unknown.example");
});

describe("every write is traced in the audit log", () => {
  it("records method, path, result and where the request came from", async () => {
    const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
      app.request(
        `${ORIGIN}/api${path}`,
        {
          method,
          headers: { "content-type": "application/json", ...headers },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
        { NORTHGATE_DB: db },
      );
    const window = {
      origin: ORIGIN,
      referer: `${ORIGIN}/bridge/action-bridge`,
      "user-agent": "Mozilla/5.0 Test",
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "cors",
      "sec-fetch-dest": "empty",
    };
    await send("POST", "/holds/NGH-ZZZZZZ/approve", window);
    // A program outside a browser: no Origin, no Sec-Fetch headers. Traced, not refused.
    await send("POST", "/holds/NGH-ZZZZZZ/approve", { "user-agent": "curl/8.7.1" });
    // Another site's page: refused, and traced.
    await send("POST", "/holds/NGH-ZZZZZZ/approve", { origin: "https://elsewhere.example" });
    const rows = db.sqlite
      .prepare("SELECT reference, detail FROM audit WHERE event = 'write_request' ORDER BY id")
      .all() as { reference: string; detail: string }[];
    const details = rows
      .slice(-3)
      .map((r) => ({ reference: r.reference, ...JSON.parse(r.detail) }));
    expect(details[0]).toMatchObject({
      reference: "NGH-ZZZZZZ",
      method: "POST",
      path: "/holds/NGH-ZZZZZZ/approve",
      result: "refused",
      origin: ORIGIN,
      referer: `${ORIGIN}/bridge/action-bridge`,
      userAgent: "Mozilla/5.0 Test",
      fetchSite: "same-origin",
    });
    expect(details[1]).toMatchObject({ origin: null, fetchSite: null, userAgent: "curl/8.7.1" });
    expect(details[2]).toMatchObject({ origin: "https://elsewhere.example", result: "refused" });
  });
});

describe("bank identity", () => {
  it("keeps Northgate's published identity and binding", () => {
    expect(site).toMatchObject({
      networkName: "northgate_blood_centre",
      agentName: "bank_desk",
      logo: "gate",
      accent: "#1E40AF",
      unitPrefix: "NGB",
      holdPrefix: "NGH",
      database: { name: "northgate-blood-centre", binding: "NORTHGATE_DB" },
    });
  });

  it.each([
    { logo: "unknown" },
    { accent: "red" },
    { agentName: "bad/name" },
    { holdPrefix: ".*H" },
    { database: { name: "test", binding: "bad binding" } },
  ])("rejects invalid identity %o", (change) => {
    expect(BankSiteSchema.safeParse({ ...site, ...change }).success).toBe(false);
  });

  it("uses only the selected database, name and reference prefixes", async () => {
    const other = createApp({
      site: {
        ...site,
        name: "Sample Bank",
        shortName: "Sample",
        unitPrefix: "ZZB",
        holdPrefix: "ZZH",
        database: { name: "sample", binding: "SAMPLE_DB" },
      },
      now: () => clock,
    });
    const url = ORIGIN + "/api";
    const missing = await other.request(url + "/stock", {}, { NORTHGATE_DB: db });
    expect(await missing.json()).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Sample's database"),
    });
    const env = { SAMPLE_DB: db };
    const stock = (await (await other.request(url + "/stock", {}, env)).json()) as ApiStock;
    expect(stock.rows[0]?.unitIds[0]).toBe("ZZB-ON-4000");
    const saved = await other.request(
      url + "/holds",
      {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ ...request(), callerOrigin: "http://127.0.0.1:8090" }),
      },
      env,
    );
    const { hold } = (await saved.json()) as { hold: ApiHold };
    expect(hold.reference).toMatch(/^ZZH-[A-Z0-9]{6}$/);
    const wrong = await other.request(
      url + "/holds/" + hold.reference.replace("ZZH", "NGH"),
      {},
      env,
    );
    expect(await wrong.json()).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Sample hold reference"),
    });
    const approved = await other.request(
      url + "/holds/" + hold.reference + "/approve",
      { method: "POST", headers: { origin: ORIGIN } },
      env,
    );
    expect(await approved.json()).toMatchObject({ ok: true, hold: { status: "approved" } });
    expect(
      db.sqlite
        .prepare(
          "SELECT reference FROM audit WHERE event = 'write_request' ORDER BY id DESC LIMIT 1",
        )
        .get(),
    ).toMatchObject({ reference: hold.reference });
  });
});

it("serializes racing confirmations and prevents overbooking another request", async () => {
  const attempts = await Promise.all([
    place({ units: 4 }),
    place({ units: 4 }),
    place({ units: 4, requestRef: "BB-555555" }),
  ]);
  expect(attempts.filter((r) => r.status === 201)).toHaveLength(1);
  expect((await row("O-")).held).toBe(4);
  expect(((await call("GET", "/holds")).body as ApiHoldList).pending).toHaveLength(1);
});

it("blocks a second hold for a request only while one is pending or approved", async () => {
  const insert = (reference: string) =>
    db.sqlite
      .exec(`INSERT INTO holds(reference,request_ref,blood_group,units,needed_by,caller_origin,status,created_at)
 SELECT '${reference}',request_ref,blood_group,1,needed_by,caller_origin,'pending',created_at FROM holds WHERE reference = 'NGH-AAAAAB'`);
  await place();
  // Pending: even a writer that skips the precheck is refused by the database.
  expect(() => insert("NGH-ABCDEF")).toThrow(/unique|constraint/i);
  expect((await place({ units: 1 })).status).toBe(409);
  // Approved: still refused.
  await call("POST", "/holds/NGH-AAAAAB/approve");
  expect(() => insert("NGH-ABCDEG")).toThrow(/unique|constraint/i);
  expect((await place({ units: 1 })).status).toBe(409);
});

it("lets a request be held again after its hold expired", async () => {
  await place();
  minutes(61);
  await call("GET", "/holds");
  expect((await call("GET", "/holds/BB-4M8XQ2")).body).toMatchObject({
    hold: { status: "expired" },
  });
  expect((await place()).status).toBe(201);
});

it("fails closed for a group with no stock row", () => {
  db.sqlite.exec("DELETE FROM stock WHERE blood_group = 'AB-'");
  expect(() =>
    db.sqlite
      .exec(`INSERT INTO holds(reference,request_ref,blood_group,units,needed_by,caller_origin,status,created_at)
 VALUES ('NGH-NOROW1','BB-NOROW1','AB-',1,'2026-12-18T12:00:00Z','http://127.0.0.1:8090','pending','2026-12-18T06:31:00Z')`),
  ).toThrow(/stock changed during confirmation/);
});

describe("split request ownership", () => {
  const split = { group: "A+", units: 1, additional: [{ group: "O-", units: 1 }] };
  const reject = (ref: string) =>
    call("POST", "/holds/" + ref + "/reject", { reason: "Unavailable" });
  const start = async () => {
    const result = await place(split);
    expect(result.status).toBe(201);
    const { hold } = result.body as { hold: ApiHold };
    expect((await reject(hold.reference)).status).toBe(200);
    return hold.additional![0]!.reference;
  };

  it.each(["pending", "approved"])(
    "blocks rebooking with a rejected root and %s child",
    async (status) => {
      const ref = await start();
      if (status === "approved")
        expect((await call("POST", "/holds/" + ref + "/approve")).status).toBe(200);
      expect(await place()).toMatchObject({
        status: 409,
        body: { reason: expect.stringContaining(ref) },
      });
      expect((await place(split)).status).toBe(409);
    },
  );

  it.each(["expired", "rejected"])(
    "allows a new root after the last child is %s",
    async (status) => {
      const ref = await start();
      if (status === "expired") minutes(60);
      else expect((await reject(ref)).status).toBe(200);
      expect((await place(split)).status).toBe(201);
      expect((await call("GET", "/holds/" + ref)).body).toMatchObject({ hold: { status } });
    },
  );

  it("checks active children again when a competing root has already been rejected", async () => {
    beforeBatch(5, async () => {
      await start();
    });
    expect((await place(split)).status).toBe(409);
    expect(db.sqlite.prepare("SELECT reference FROM holds").all()).toHaveLength(2);
    expect(
      db.sqlite.prepare("SELECT id FROM audit WHERE event = 'hold_requested'").all(),
    ).toHaveLength(2);
  });

  it("returns the same split for concurrent identical confirmations and later retries", async () => {
    let saved: ApiHold | undefined;
    beforeBatch(5, async () => {
      const result = await place(split);
      expect(result.status).toBe(201);
      saved = (result.body as { hold: ApiHold }).hold;
    });
    const retry = await place(split);
    expect(saved).toBeDefined();
    expect(retry).toMatchObject({ status: 200, body: { duplicate: true, hold: saved } });
    expect(await place(split)).toMatchObject({
      status: 200,
      body: { duplicate: true, hold: saved },
    });
    expect((await place({ ...split, additional: [{ group: "O-", units: 2 }] })).status).toBe(409);
    expect(db.sqlite.prepare("SELECT reference FROM holds").all()).toHaveLength(2);
  });
});

describe("shared demo controls", () => {
  const refill = () => call("POST", "/refill");
  it("refills below seed once, preserves higher groups and holds, and audits only changed rows", async () => {
    await place();
    await call("PUT", "/stock/O-", { units: 3, earliestExpiry: "2026-12-22" });
    await call("PUT", "/stock/A+", { units: 21, earliestExpiry: "2026-12-22" });
    const prev = await stock();
    const holds = db.sqlite.prepare("SELECT * FROM holds").all();
    const pair = await Promise.all([refill(), refill()]);
    expect(pair.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(pair.find((r) => r.status === 200)?.body).toEqual({ ok: true, groups: 1 });
    expect(db.sqlite.prepare("SELECT * FROM holds").all()).toEqual(holds);
    expect(await row("O-")).toMatchObject({
      units: 6,
      earliestExpiry: "2026-12-27",
      unitIds: expect.arrayContaining(["NGB-ON-4006"]),
    });
    expect((await row("A+")).units).toBe(21);
    expect((await stock()).stockVersion).toBe(prev.stockVersion + 1);
    expect(db.sqlite.prepare("SELECT * FROM audit WHERE event='refill'").all()).toHaveLength(1);
    minutes(1);
    expect((await refill()).body).toEqual({ ok: true, groups: 0 });
    expect((await stock()).stockVersion).toBe(prev.stockVersion + 1);
  });
  it("rejects an edit and an approval that raced a refill, then approves fresh IDs", async () => {
    await place();
    await call("PUT", "/stock/O-", { units: 3, earliestExpiry: "2026-12-22" });
    beforeBatch(3, async () => {
      await refill();
    });
    expect(
      (await call("PUT", "/stock/O-", { units: 2, earliestExpiry: "2026-12-22" })).status,
    ).toBe(409);
    minutes(1);
    await call("PUT", "/stock/O-", { units: 3, earliestExpiry: "2026-12-22" });
    beforeBatch(4, async () => {
      await refill();
    });
    const approve = () => call("POST", "/holds/NGH-AAAAAB/approve");
    expect((await approve()).status).toBe(409);
    expect((await approve()).body).toMatchObject({
      hold: { unitIds: ["NGB-ON-4012", "NGB-ON-4013"] },
    });
  });
});
