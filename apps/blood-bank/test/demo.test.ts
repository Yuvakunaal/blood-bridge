import { BankSiteSchema } from "@bb/schemas";
import { it, expect } from "vitest";
import northgate from "../../../sites/northgate.json";
import riverside from "../../../sites/riverside.json";
import hillview from "../../../sites/hillview.json";
import { createApp } from "../server/app.js";
import nightly from "../server/nightly.js";
import { migratedDb } from "./sqlite-d1.js";

const start = new Date("2026-12-19T21:30:00Z");
function demo(config = northgate) {
  const site = BankSiteSchema.parse(config);
  const db = migratedDb(start, site);
  let time = start.getTime();
  const app = createApp({ site, now: () => new Date(time) });
  const post = async (path: string, body: unknown = {}, ip = "192.0.2.1", spoof = "") => {
    const response = await app.request(
      "https://example.test/api/" + path,
      {
        method: path.startsWith("stock/") ? "PUT" : "POST",
        body: JSON.stringify(body),
        headers: { "cf-connecting-ip": ip, "x-forwarded-for": spoof, "x-real-ip": spoof },
      },
      { [site.database.binding]: db },
    );
    return {
      status: Number(response.headers.get("x-refusal-status") ?? response.status),
      ...((await response.json()) as {
        ok: boolean;
        reason?: string;
        hold?: { reference: string; unitIds: string[] };
      }),
    };
  };
  const create = (id: number, ip?: string, group = "O+", units = 1) =>
    post(
      "holds",
      {
        group,
        units,
        requestRef: "BB-" + String(id).padStart(6, "A"),
        callerOrigin: "http://127.0.0.1:8090",
        neededBy: new Date(time + 10800000).toISOString(),
      },
      ip,
      "198.51.100." + id,
    );
  const lookup = async (path: string) =>
    (
      await app.request("https://example.test/api/" + path, {}, { [site.database.binding]: db })
    ).json();
  return {
    db,
    post,
    create,
    lookup,
    advance: () => {
      time += 3600000;
    },
  };
}

it("atomically caps pending confirmations per edge client and releases slots on decision and expiry", async () => {
  const { create, db, post, advance } = demo();
  const results = await Promise.all([2, 3, 4, 5, 6, 7].map((n) => create(n)));
  expect(results.filter((r) => r.ok)).toHaveLength(5);
  expect(results.find((r) => !r.ok)).toMatchObject({
    status: 429,
    reason: expect.stringContaining("22:30:00 UTC"),
  });
  expect(db.sqlite.prepare("SELECT * FROM holds").all()).toHaveLength(5);
  expect((await create(8, "192.0.2.2")).status).toBe(201);
  expect(
    (
      await post("holds/" + results.find((r) => r.ok)!.hold!.reference + "/reject", {
        reason: "Sample decision",
      })
    ).ok,
  ).toBe(true);
  expect((await create(9)).ok).toBe(true);
  advance();
  expect((await create(10)).ok).toBe(true);
});

it.each(["holds", "holds/NGH-AAAAAA/approve", "holds/NGH-AAAAAA/reject", "stock/O-"])(
  "limits %s attempts independently under contention",
  async (path) => {
    const { post, advance, db } = demo();
    const results = await Promise.all(
      Array.from({ length: 31 }, (_, i) => post(path, {}, undefined, String(i))),
    );
    expect(results.filter((r) => r.status === 429)).toHaveLength(1);
    expect((await post(path, {}, "192.0.2.2")).status).not.toBe(429);
    expect((await post(path === "holds" ? "stock/O-" : "holds")).status).not.toBe(429);
    expect(JSON.stringify(db.sqlite.prepare("SELECT * FROM write_budget").all())).not.toContain(
      "192.0.2.",
    );
    advance();
    expect((await post(path)).status).not.toBe(429);
  },
);

it("keeps a nine-unit judge split, confirmation retry, decision and lookup far below all limits", async () => {
  for (const [bank, units] of [
    [riverside, 8],
    [northgate, 1],
  ] as const) {
    const { create, db, post, lookup } = demo(bank);
    const saved = await create(2, undefined, "O-", units);
    expect(saved.status).toBe(201);
    expect((await create(2, undefined, "O-", units)).hold).toEqual(saved.hold);
    const path = "holds/" + saved.hold!.reference;
    expect((await post(path + "/approve")).ok).toBe(true);
    expect(await lookup(path)).toMatchObject({ hold: { status: "approved" } });
    expect(
      db.sqlite.prepare("SELECT count(*) AS n FROM write_budget GROUP BY action ORDER BY n").all(),
    ).toEqual([{ n: 1 }, { n: 2 }]);
    expect(db.sqlite.prepare("SELECT status FROM holds").get()).toMatchObject({
      status: "approved",
    });
  }
});

it("restores each bank once per night, isolates failures and preserves the 24-hour boundary and newer siblings", async () => {
  const { db, create } = demo();
  for (const n of [2, 3, 4, 5]) expect((await create(n)).ok).toBe(true);
  db.sqlite.exec(`UPDATE holds SET created_at='2026-12-18T21:30:00.000Z';
 UPDATE holds SET created_at='2026-12-18T21:29:59.999Z' WHERE request_ref IN ('BB-AAAAA2','BB-AAAAA3');
 UPDATE holds SET parent_reference=(SELECT reference FROM holds WHERE request_ref='BB-AAAAA3') WHERE request_ref='BB-AAAAA4';
 UPDATE stock SET units=0 WHERE blood_group='O-';`);
  const env = { NORTHGATE_DB: db, RIVERSIDE_DB: demo(riverside).db };
  const event = { scheduledTime: start.getTime() };
  await expect(nightly.scheduled(event, env)).rejects.toThrow("incomplete");
  const all = { ...env, HILLVIEW_DB: demo(hillview).db };
  await nightly.scheduled(event, all);
  expect(
    db.sqlite
      .prepare("SELECT request_ref FROM holds ORDER BY 1")
      .all()
      .map((r) => r.request_ref),
  ).toEqual(["BB-AAAAA3", "BB-AAAAA4", "BB-AAAAA5"]);
  for (const config of [northgate, riverside, hillview]) {
    const bank = all[config.database.binding as keyof typeof all];
    expect(bank.sqlite.prepare("SELECT value FROM meta WHERE key='stock_version'").get()).toEqual({
      value: 2,
    });
    for (const seed of config.seed.stock)
      expect(
        bank.sqlite.prepare("SELECT units,pinned FROM stock WHERE blood_group=?").get(seed.group),
      ).toEqual({ units: seed.units, pinned: 0 });
  }
});
it("carries serials past four digits without reusing an earlier range", async () => {
  const { db, post, create } = demo();
  db.sqlite.exec("UPDATE stock SET first_serial=9999 WHERE blood_group='O+'");
  const saved = await create(2);
  expect((await post("holds/" + saved.hold!.reference + "/approve")).hold?.unitIds).toEqual([
    "NGB-OP-9999",
  ]);
  expect(db.sqlite.prepare("SELECT serial FROM stock_live WHERE blood_group='O+'").get()).toEqual({
    serial: 10000,
  });
});
it("refuses a stale approval across the nightly reset and preserves the pending request", async () => {
  const { db, post, create } = demo();
  const saved = await create(2);
  const path = "holds/" + saved.hold!.reference + "/approve";
  const batch = db.batch.bind(db);
  db.batch = async (statements) => {
    if (statements.length === 4) {
      db.batch = batch;
      await nightly.scheduled(
        { scheduledTime: start.getTime() },
        { NORTHGATE_DB: db, RIVERSIDE_DB: demo(riverside).db, HILLVIEW_DB: demo(hillview).db },
      );
    }
    return batch(statements);
  };
  expect((await post(path)).status).toBe(409);
  expect((await post(path)).hold?.unitIds).toEqual(["NGB-OP-4118"]);
});
