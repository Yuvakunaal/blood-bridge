import type { D1Database } from "./d1.js";

const hour = 3600000;
export function waitMessage(until: number) {
  return (
    "This demo limit has been reached. Please try again at " +
    new Date(until).toISOString().slice(11, 19) +
    " UTC."
  );
}

// Pages sets CF-Connecting-IP at the edge. Local requests share one bucket.
// Keep only a per-bank salted digest in short-lived accounting rows.
export async function budget(db: D1Database, ip: string, action: string, now: number) {
  const { salt } = (await db
    .prepare("SELECT salt FROM client_salt WHERE id=1")
    .first<{ salt: string }>())!;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ip));
  const client = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  await db.batch([
    db.prepare("DELETE FROM write_budget WHERE at <= ?").bind(now - hour),
    db.prepare("DELETE FROM hold_clients WHERE until_ms <= ?").bind(now),
  ]);
  const result = await db
    .prepare(
      `INSERT INTO write_budget SELECT ?,?,? WHERE
    (SELECT count(*) FROM write_budget WHERE client=? AND action=?) < 30`,
    )
    .bind(client, action, now, client, action)
    .run();
  if (result.meta.changes) return { client };
  const first = await db
    .prepare("SELECT min(at) AS oldest FROM write_budget WHERE client=? AND action=?")
    .bind(client, action)
    .first<{ oldest: number }>();
  return { reason: waitMessage((first?.oldest ?? now) + hour) };
}
