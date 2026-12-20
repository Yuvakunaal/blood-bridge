import { expect, it } from "vitest";
import { BankSiteSchema } from "@bb/schemas";
import northgate from "../../../sites/northgate.json";
import riverside from "../../../sites/riverside.json";
import hillview from "../../../sites/hillview.json";
import { onRequest } from "../functions/api/[[route]].js";
import { migratedDb } from "./sqlite-d1.js";
import type { Env } from "../server/d1.js";
import type { ApiStock } from "../server/types.js";

const sites = [northgate, riverside, hillview].map((s) => BankSiteSchema.parse(s));
function request(origin: string, env: Env, path = "stock", body?: object) {
  return onRequest({
    env,
    request: new Request(
      origin + "/api/" + path,
      body
        ? {
            method: "POST",
            headers: { origin, "content-type": "application/json" },
            body: JSON.stringify(body),
          }
        : {},
    ),
    waitUntil() {},
    passThroughOnException() {},
  });
}

it("fails closed on missing, ambiguous or mismatched bank bindings", async () => {
  const db = migratedDb();
  try {
    for (const env of [{}, { HILLVIEW_DB: db }, { NORTHGATE_DB: db, RIVERSIDE_DB: db }]) {
      expect((await request(northgate.origins.local, env)).status).toBe(503);
    }
  } finally {
    db.sqlite.close();
  }
});

it("keeps each site's seed, holds, approval, audit and stock isolated", async () => {
  const banks = sites.map((site) => {
    const db = migratedDb(undefined, site);
    const call = async (path: string, body?: object) =>
      (await request(site.origins.local, { [site.database.binding]: db }, path, body)).json();
    return { site, db, call };
  });
  try {
    for (const { site, call } of banks) {
      const result = (await call("stock")) as ApiStock;
      expect(result.bank).toMatchObject({
        id: site.id,
        name: site.name,
        travelMinutes: site.travelMinutes,
      });
      expect(result.rows.map((row) => [row.group, row.units])).toEqual(
        site.seed.stock.map((row) => [row.group, row.units]),
      );
      expect(result.rows[0]?.unitIds[0]).toBe(site.unitPrefix + "-ON-4000");
    }
    for (const [index, { site, db, call }] of banks.entries()) {
      const data = (await call("holds", {
        requestRef: "BB-ABC123",
        group: "O-",
        units: 1,
        neededBy: new Date(Date.now() + 7200000).toISOString(),
        callerOrigin: "http://127.0.0.1:8090",
      })) as { hold: { reference: string } };
      const ref = data.hold.reference;
      expect(ref.startsWith(site.holdPrefix + "-")).toBe(true);
      for (const other of banks)
        if (other.site.id !== site.id)
          expect(await other.call("holds/" + ref)).toMatchObject({ ok: false });
      expect(await call("holds/" + ref + "/approve", {})).toMatchObject({
        ok: true,
        hold: { status: "approved" },
      });
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM audit WHERE event='write_request'").get(),
      ).toMatchObject({ n: 2 });
      for (const [j, other] of banks.entries()) {
        const stock = (await other.call("stock")) as ApiStock;
        expect(stock.rows[0]?.units).toBe(other.site.seed.stock[0]!.units - (j <= index ? 1 : 0));
      }
    }
  } finally {
    for (const { db } of banks) db.sqlite.close();
  }
});
