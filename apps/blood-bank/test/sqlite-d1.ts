import type { BankSite } from "@bb/schemas";
// @ts-expect-error Plain Node build script.
import { seedSql } from "../../../scripts/northgate-seed.mjs";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "../server/d1.js";

/*
 * A D1 binding on Node's built-in SQLite, for tests. D1 is SQLite, so the server's SQL,
 * constraints and partial indexes run as written. batch() is one transaction, as on D1.
 */

// import.meta.dirname, not import.meta.url: under jsdom the URL is not a file: URL.
const MIGRATIONS = path.join(import.meta.dirname, "..", "migrations");

function value(v: unknown): SQLInputValue {
  if (v === undefined) throw new Error("D1 does not bind undefined.");
  if (typeof v === "boolean") return v ? 1 : 0;
  return v as SQLInputValue;
}

class Statement implements D1PreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: SQLInputValue[] = [],
  ) {}
  bind(...values: unknown[]) {
    return new Statement(this.db, this.sql, values.map(value));
  }
  async first<T>() {
    return (this.db.prepare(this.sql).get(...this.params) as T | undefined) ?? null;
  }
  async all<T>(): Promise<D1Result<T>> {
    return { results: this.db.prepare(this.sql).all(...this.params) as T[], meta: { changes: 0 } };
  }
  async run(): Promise<D1Result> {
    return this.runNow();
  }
  runNow(): D1Result {
    const { changes } = this.db.prepare(this.sql).run(...this.params);
    return { results: [], meta: { changes: Number(changes) } };
  }
}

// Resolve at runtime so Vite's jsdom client does not try to bundle node:sqlite on Node 22.
const SQLite = process.getBuiltinModule("node:sqlite");
export class SqliteD1 implements D1Database {
  readonly sqlite = new SQLite.DatabaseSync(":memory:");
  prepare(sql: string) {
    return new Statement(this.sqlite, sql);
  }
  async batch(statements: D1PreparedStatement[]) {
    this.sqlite.exec("BEGIN");
    try {
      const results = statements.map((s) => (s as Statement).runNow());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

/** A fresh database with every migration applied, as `wrangler d1 migrations apply` does. */
export function migratedDb(at?: Date, site?: BankSite): SqliteD1 {
  const db = new SqliteD1();
  for (const file of readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    let sql =
      site && file === "0002_seed.sql"
        ? seedSql(site)
        : readFileSync(path.join(MIGRATIONS, file), "utf8");
    // Seed times are SQLite's 'now'; tests pin them to the test clock.
    if (at) sql = sql.replaceAll("'now'", `'${at.toISOString().replace("T", " ").slice(0, 19)}'`);
    db.sqlite.exec(sql);
  }
  return db;
}
