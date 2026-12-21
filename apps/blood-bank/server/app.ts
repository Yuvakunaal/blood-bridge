import type { BankSite } from "@bb/schemas";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { createBankDb, type Refused } from "./bank-db.js";
import { budget } from "./limits.js";
import { restore } from "./maintenance.js";
import type { Env } from "./d1.js";

// Workers refuse code generation, so Zod runs its interpreted validators here.
z.config({ jitless: true });

/*
 * Northgate's API, served by the Pages Function in functions/api/[[route]].ts on
 * Northgate's own origin (docs/plan-m2.md, "API"). The page, its action bridge and the
 * hold window call it same-origin, so it sends no CORS header and refuses writes from
 * any other origin (403). Business refusals answer HTTP 200 with {ok: false, reason}. It never receives a model key, chat text or patient details.
 */

export interface AppOptions {
  site: BankSite;
  now?: () => Date;
  random?: (bytes: Uint8Array) => Uint8Array;
}

export function createApp(options: AppOptions) {
  const { shortName, database, holdPrefix } = options.site;
  const auditPath = new RegExp(`/holds/(${holdPrefix}-[A-Z0-9]{6})\\b`, "i");
  const NO_DB = `${shortName}'s database is not connected. Bind the D1 database ${database.name} as ${database.binding}.`;
  const NO_TABLES = `${shortName}'s database has no tables yet. Apply the migrations in apps/blood-bank/migrations.`;
  const FAILED = `${shortName}'s stock service failed. Try again in a moment.`;

  const now = options.now ?? (() => new Date());
  const random = options.random ?? ((bytes: Uint8Array) => crypto.getRandomValues(bytes));
  const app = new Hono<{ Bindings: Env }>().basePath("/api");

  app.use("*", async (c, next) => {
    // A write must come from this site's own page, bridge or window. Browsers send
    // Origin on every POST and PUT; Sec-Fetch-Site covers the rest.
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("origin");
      const fetchSite = c.req.header("sec-fetch-site");
      const own = new URL(c.req.url).origin;
      if ((origin && origin !== own) || (!origin && fetchSite && fetchSite !== "same-origin")) {
        await recordWrite(c, "refused");
        return c.json(
          { ok: false, reason: `Only ${shortName}'s own pages can change stock or holds.` },
          403,
        );
      }
      await next();
      await recordWrite(c);
    } else await next();
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
  });

  /**
   * Every write, in the audit log, with where it came from: method, path, the result,
   * and the request's Origin, Referer, User-Agent and Sec-Fetch headers. The staff page
   * has no sign-in (docs/plan-m2.md, Known limits), so this is how a hold save or
   * approval is traced back to the page, window or program that sent it.
   */
  async function recordWrite(c: Context<{ Bindings: Env }>, outcome?: string) {
    const db = c.env?.[database.binding];
    if (!db) return;
    const path = new URL(c.req.url).pathname.replace(/^\/api/, "");
    let result = outcome;
    let reference = auditPath.exec(path)?.[1]?.toUpperCase() ?? null;
    if (!result) {
      try {
        const body = (await c.res.clone().json()) as {
          ok?: boolean;
          hold?: { reference?: string };
        };
        result = body.ok === false ? "refused" : "ok";
        reference ??= body.hold?.reference ?? null;
      } catch {
        result = String(c.res.status);
      }
    }
    const header = (name: string) => c.req.header(name)?.slice(0, 200) ?? null;
    try {
      await db
        .prepare(
          "INSERT INTO audit (at, event, reference, detail) VALUES (?, 'write_request', ?, ?)",
        )
        .bind(
          now().toISOString(),
          reference,
          JSON.stringify({
            method: c.req.method,
            path,
            result,
            origin: header("origin"),
            referer: header("referer"),
            userAgent: header("user-agent"),
            fetchSite: header("sec-fetch-site"),
            fetchMode: header("sec-fetch-mode"),
            fetchDest: header("sec-fetch-dest"),
          }),
        )
        .run();
    } catch {
      /* The write itself has already been answered; its trace is best effort. */
    }
  }

  async function limit(c: Context<{ Bindings: Env }>, action: string) {
    const db = c.env?.[database.binding];
    if (!db) throw new MissingDatabase();
    return budget(db, c.req.header("cf-connecting-ip") ?? "local", action, now().getTime());
  }
  const bankDb = (c: Context<{ Bindings: Env }>) => {
    const db = c.env?.[database.binding];
    if (!db) throw new MissingDatabase();
    return createBankDb({ db, site: options.site, now: options.now, random });
  };

  // A refusal is an answer, not a failure: HTTP 200 with ok false and the reason, so the
  // page, bridge and window show it without the browser logging a failed request. The
  // kind of refusal (400, 404 or 409) is in X-Refusal-Status for anyone debugging.
  const send = <T extends object>(c: Context, value: T | Refused) => {
    if ("ok" in value && value.ok === false) {
      const { status, ...body } = value as Refused;
      c.header("X-Refusal-Status", String(status));
      return c.json(body);
    }
    return c.json(value);
  };

  const body = async (c: Context) => {
    try {
      return (await c.req.json()) as unknown;
    } catch {
      return undefined;
    }
  };

  app.get("/stock", async (c) => c.json(await bankDb(c).readStock()));
  app.post("/refill", async (c) => {
    const db = c.env?.[database.binding];
    if (!db) throw new MissingDatabase();
    return send(c, await restore(db, options.site, now()));
  });
  app.put("/stock/:group", async (c) => {
    const cap = await limit(c, "edit");
    if (!cap.client) return send(c, { ok: false, status: 429, reason: cap.reason });
    return send(c, await bankDb(c).editStock(c.req.param("group"), await body(c)));
  });
  app.post("/holds/check", async (c) => send(c, await bankDb(c).checkHold(await body(c))));
  app.post("/holds", async (c) => {
    const cap = await limit(c, "create");
    if (!cap.client) return send(c, { ok: false, status: 429, reason: cap.reason });
    const result = await bankDb(c).createHold(await body(c), cap.client);
    if (!result.ok) return send(c, result);
    return c.json(result, result.duplicate ? 200 : 201);
  });
  app.get("/stock-edits", async (c) => c.json(await bankDb(c).stockEdits()));
  app.get("/holds", async (c) =>
    c.json(await bankDb(c).listHolds(c.req.query("history") === "all")),
  );
  app.get("/holds/:reference", async (c) =>
    send(c, await bankDb(c).lookup(c.req.param("reference"))),
  );
  app.post("/holds/:reference/approve", async (c) => {
    const cap = await limit(c, "approve");
    if (!cap.client) return send(c, { ok: false, status: 429, reason: cap.reason });
    return send(c, await bankDb(c).approveHold(c.req.param("reference")));
  });
  app.post("/holds/:reference/reject", async (c) => {
    const cap = await limit(c, "reject");
    if (!cap.client) return send(c, { ok: false, status: 429, reason: cap.reason });
    return send(c, await bankDb(c).rejectHold(c.req.param("reference"), await body(c)));
  });

  app.notFound((c) => c.json({ ok: false, reason: `No such ${shortName} API route.` }, 404));
  app.onError((error, c) => {
    const missing = error instanceof MissingDatabase;
    const noTables = /no such table/i.test(String(error?.message));
    if (!missing && !noTables) console.error(`${shortName} API error:`, error);
    return c.json(
      { ok: false, reason: missing ? NO_DB : noTables ? NO_TABLES : FAILED },
      missing || noTables ? 503 : 500,
    );
  });

  return app;
}

class MissingDatabase extends Error {}
