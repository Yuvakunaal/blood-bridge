// Northgate's local D1 database, for `pnpm local` and the dev servers. Never touches the
// Cloudflare account: everything runs with --local in apps/blood-bank/.wrangler/state.
//
//   node scripts/northgate-d1.mjs migrate   apply apps/blood-bank/migrations (idempotent)
//   node scripts/northgate-d1.mjs reset     clear holds and put the seed stock back; safe while
//                                           pnpm local is running
//   node scripts/northgate-d1.mjs api       migrate, then serve the API on :8788 for the
//                                           Vite dev server's /api proxy (pnpm dev:bank)
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROOT } from "./lib/sites.mjs";
import { seedSql } from "./northgate-seed.mjs";

export const BANK_DIR = path.join(ROOT, "apps", "blood-bank");
export const WRANGLER = path.join(BANK_DIR, "node_modules", ".bin", "wrangler");
export const PERSIST = ".wrangler/state";
export const DATABASE = "northgate-blood-centre";
/** The local database id in wrangler.dev.jsonc; `pages dev --d1` uses the same id. */
export const LOCAL_ID = "northgate-local";
export const BINDING = "NORTHGATE_DB";
export const COMPATIBILITY_DATE = "2026-12-01";

export function migrateLocal() {
  const result = spawnSync(
    WRANGLER,
    [
      "d1",
      "migrations",
      "apply",
      DATABASE,
      "--local",
      "-c",
      "wrangler.dev.jsonc",
      "--persist-to",
      PERSIST,
    ],
    { cwd: BANK_DIR, stdio: "inherit", env: { ...process.env, CI: "1" } },
  );
  if (result.status !== 0) throw new Error("Local D1 migration failed.");
}

/**
 * Back to the seed: no holds, no audit rows, the seed stock and stock version 1. Runs SQL
 * on the local database, so it is safe while wrangler pages dev has it open.
 */
export function resetLocal() {
  migrateLocal();
  const site = JSON.parse(readFileSync(path.join(ROOT, "sites", "northgate.json"), "utf8"));
  const dir = mkdtempSync(path.join(tmpdir(), "northgate-reset-"));
  const file = path.join(dir, "reset.sql");
  writeFileSync(
    file,
    [
      "DELETE FROM holds;",
      "DELETE FROM audit;",
      "DELETE FROM stock;",
      "UPDATE meta SET value = 1 WHERE key = 'stock_version';",
      seedSql(site),
    ].join("\n"),
  );
  try {
    const result = spawnSync(
      WRANGLER,
      [
        "d1",
        "execute",
        DATABASE,
        "--local",
        "-c",
        "wrangler.dev.jsonc",
        "--persist-to",
        PERSIST,
        "--file",
        file,
      ],
      { cwd: BANK_DIR, stdio: "inherit", env: { ...process.env, CI: "1" } },
    );
    if (result.status !== 0) throw new Error("Local D1 reset failed.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** wrangler pages dev for Northgate: its static files, its Functions and the local D1. */
export function pagesDevArgs(dir, port) {
  return [
    "pages",
    "dev",
    dir,
    "--port",
    String(port),
    "--ip",
    "localhost",
    "--d1",
    `${BINDING}=${LOCAL_ID}`,
    "--persist-to",
    PERSIST,
    "--compatibility-date",
    COMPATIBILITY_DATE,
    "--show-interactive-dev-session=false",
  ];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const command = process.argv[2];
  if (command === "migrate") migrateLocal();
  else if (command === "reset") resetLocal();
  else if (command === "api") {
    migrateLocal();
    const child = spawn(WRANGLER, pagesDevArgs("public/northgate", 8788), {
      cwd: BANK_DIR,
      stdio: "inherit",
      env: { ...process.env, CI: "1" },
    });
    child.on("exit", (code) => process.exit(code ?? 0));
  } else {
    console.error("Use: node scripts/northgate-d1.mjs migrate|reset|api");
    process.exit(1);
  }
}
