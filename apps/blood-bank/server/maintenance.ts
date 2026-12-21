import type { BankSite } from "@bb/schemas";
import type { D1Database } from "./d1.js";
import { waitMessage } from "./limits.js";

// All eligibility tests, audit records, range changes and the version increment
// share a D1 transaction. An edit with an older expectedVersion will then fail.
export async function restore(db: D1Database, site: BankSite, at: Date, nightly = false) {
  const time = at.getTime();
  const key = nightly ? "nightly" : "refill";
  const since = nightly
    ? Math.floor((time + 9000000) / 86400000) * 86400000 - 9000000
    : time - 59999;
  const ready = "NOT EXISTS (SELECT 1 FROM meta WHERE key=? AND value>=?)";
  const seed = JSON.stringify(site.seed.stock);
  const target = `WITH seed AS (SELECT value->>'group' AS blood_group, value->>'units' AS amount,
 value->>'expiresInDays' AS days, value->>'updatedMinutesAgo' AS age FROM json_each(?)),
 targets AS (SELECT * FROM stock_live JOIN seed USING(blood_group)
 WHERE (? OR units < amount) AND ${ready})`;
  const params = [seed, Number(nightly), key, since];
  const iso = at.toISOString();
  const cleanup = nightly
    ? [
        db
          .prepare(
            `DELETE FROM holds WHERE COALESCE(parent_reference,reference) IN
 (SELECT COALESCE(parent_reference,reference) FROM holds GROUP BY 1 HAVING MAX(created_at) < ?) AND ${ready}`,
          )
          .bind(new Date(time - 86400000).toISOString(), key, since),
        db.prepare("DELETE FROM write_budget WHERE at <= ?").bind(time - 3600000),
        db.prepare("DELETE FROM hold_clients WHERE until_ms <= ?").bind(time),
      ]
    : [];
  const [, change, , stamp] = await db.batch([
    db
      .prepare(
        target +
          " UPDATE meta SET value=value+1 WHERE key='stock_version' AND EXISTS(SELECT 1 FROM targets)",
      )
      .bind(...params),
    db
      .prepare(
        target +
          ` INSERT INTO audit(at,event,detail) SELECT ?, 'stock_edited',
 json_object('group',blood_group,'from',units,'to',amount,'source',?) FROM targets`,
      )
      .bind(...params, iso, key),
    db
      .prepare(
        target +
          ` UPDATE stock AS s SET units=t.amount, first_serial=t.next_free % 10000,
 earliest_expiry=CASE WHEN t.amount>0 THEN date(?, '+'||t.days||' days') END,
 updated_at=?, pinned=?, seed_expires_in_days=t.days, seed_minutes_ago=t.age
 FROM targets t WHERE s.blood_group=t.blood_group`,
      )
      .bind(...params, iso, iso, Number(!nightly)),
    db
      .prepare(`INSERT INTO audit(at,event,detail) SELECT ?,?, '{}' WHERE ${ready}`)
      .bind(iso, key, key, since),
    ...cleanup,
    db
      .prepare(`INSERT OR REPLACE INTO meta(key,value) SELECT ?,? WHERE ${ready}`)
      .bind(key, time, key, since),
  ]);
  if (!stamp?.meta.changes) {
    const last = await db
      .prepare("SELECT value FROM meta WHERE key=?")
      .bind(key)
      .first<{ value: number }>();
    return {
      ok: false as const,
      status: 429 as const,
      reason: waitMessage((last?.value ?? time) + 60000),
    };
  }
  return { ok: true as const, groups: change!.meta.changes };
}
