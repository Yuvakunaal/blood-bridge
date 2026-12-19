/*
 * The part of Cloudflare's D1 binding this server uses. Declared here so the server, its
 * tests (which run it on SQLite) and the page code that shares its types need no
 * Workers type package.
 */

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  meta: { changes: number };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  /** Runs the statements in order as one transaction: all of them, or none. */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

/** The bindings the Northgate Pages project gives its Functions. */
export interface Env {
  /** D1 database "northgate-blood-centre", bound as NORTHGATE_DB. */
  NORTHGATE_DB?: D1Database;
}
