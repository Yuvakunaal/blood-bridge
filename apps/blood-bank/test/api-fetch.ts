import { BankSiteSchema, type BankSite } from "@bb/schemas";
import northgate from "../../../sites/northgate.json";
import { createApp } from "../server/app.js";
import { migratedDb, type SqliteD1 } from "./sqlite-d1.js";

/*
 * A fetch that answers from Northgate's real API and a fresh SQLite database, so page,
 * bridge and window code is tested against the server it calls in production. Writes
 * carry the page's own Origin, as a browser sends them.
 */
export function apiFetch(options: { now?: () => Date; db?: SqliteD1; site?: BankSite } = {}) {
  const site = BankSiteSchema.parse(options.site ?? northgate);
  const db = options.db ?? migratedDb(options.now?.(), site);
  let seq = 0;
  const app = createApp({
    site,
    ...(options.now ? { now: options.now } : {}),
    random: (bytes) => {
      seq++;
      bytes.fill(0);
      bytes[bytes.length - 1] = seq;
      return bytes;
    },
  });
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    calls.push({
      method,
      path: url.pathname,
      ...(init.body ? { body: JSON.parse(String(init.body)) } : {}),
    });
    const headers = new Headers(init.headers);
    // A browser's own Origin, when a check forwards it, is kept for the audit log.
    if (method !== "GET" && !headers.has("origin")) headers.set("origin", url.origin);
    return app.request(url.href, { ...init, headers }, { [site.database.binding]: db });
  };
  return { fetch: fetch as typeof globalThis.fetch, db, calls };
}
