// Local-only D1 commands. The original Northgate command names and storage stay valid.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { ROOT, loadSites } from "./lib/sites.mjs";
import { seedSql } from "./northgate-seed.mjs";

export const BANK_DIR = path.join(ROOT, "apps", "blood-bank");
export const WRANGLER = path.join(BANK_DIR, "node_modules", ".bin", "wrangler");
const compatibilityDate = "2026-12-01";
const localId = (site) => site.id + "-local";
export function persistence(site) {
  const root = process.env.BB_LOCAL_STATE || path.join(BANK_DIR, ".wrangler");
  return path.resolve(root, site.id === "northgate" ? "state" : "state-" + site.id);
}

// Keep the original migration filenames, including Northgate's already applied seed.
// Stage SQL outside dist so Pages never serves database files. The staged folder is
// emptied first: a migration removed from apps/blood-bank/migrations (or left by another
// branch's build) must never be applied from a stale copy.
export function stageDatabase(
  site,
  {
    stagingRoot = path.join(BANK_DIR, ".wrangler", "banks"),
    source = path.join(BANK_DIR, "migrations"),
  } = {},
) {
  const dir = path.join(stagingRoot, site.id);
  const migrations = path.join(dir, "migrations");
  rmSync(migrations, { recursive: true, force: true });
  mkdirSync(migrations, { recursive: true });
  for (const file of readdirSync(source).filter((name) => name.endsWith(".sql"))) {
    const sql =
      file === "0002_seed.sql" ? seedSql(site) : readFileSync(path.join(source, file), "utf8");
    writeFileSync(path.join(migrations, file), sql);
  }
  const config = path.join(dir, "wrangler.dev.json");
  writeFileSync(
    config,
    JSON.stringify(
      {
        name: site.database.name + "-local",
        compatibility_date: compatibilityDate,
        d1_databases: [
          {
            binding: site.database.binding,
            database_name: site.database.name,
            database_id: localId(site),
            migrations_dir: "migrations",
          },
        ],
      },
      null,
      2,
    ),
  );
  return config;
}

function d1(site, command, args = []) {
  const config = stageDatabase(site);
  const result = spawnSync(
    WRANGLER,
    [
      "d1",
      ...command,
      site.database.name,
      "--local",
      "-c",
      config,
      "--persist-to",
      persistence(site),
      ...args,
    ],
    { cwd: BANK_DIR, stdio: "inherit", env: { ...process.env, CI: "1" } },
  );
  if (result.status !== 0)
    throw new Error(site.name + " local D1 " + command.join(" ") + " failed.");
}
export function migrateLocal(site) {
  d1(site, ["migrations", "apply"]);
}
export function resetLocal(site) {
  migrateLocal(site);
  const sql = [
    "DELETE FROM hold_clients;",
    "DELETE FROM write_budget;",
    "DELETE FROM meta WHERE key IN ('nightly','refill');",
    "DELETE FROM holds;",
    "DELETE FROM audit;",
    "DELETE FROM stock;",
    "UPDATE meta SET value = 1 WHERE key = 'stock_version';",
    seedSql(site),
  ].join("\n");
  d1(site, ["execute"], ["--command", sql]);
}
export function pagesDevArgs(site, api = false) {
  const port = Number(new URL(site.origins.local).port);
  return [
    "pages",
    "dev",
    (api ? "public/" : "dist/") + site.id,
    "--port",
    String(api ? 8788 + port - 8081 : port),
    "--inspector-port",
    String(10000 + port + (api ? 100 : 0)),
    "--ip",
    "localhost",
    "--d1",
    `${site.database.binding}=${localId(site)}`,
    "--persist-to",
    persistence(site),
    "--compatibility-date",
    compatibilityDate,
    "--show-interactive-dev-session=false",
  ];
}
export function startBank(site, api = false) {
  return spawn(WRANGLER, pagesDevArgs(site, api), {
    cwd: BANK_DIR,
    stdio: "inherit",
    env: { ...process.env, CI: "1" },
  });
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [command, id = "northgate"] = process.argv.slice(2);
  const site = loadSites().banks.find((bank) => bank.id === id);
  if (!site) throw new Error("Unknown bank: " + id);
  if (command === "migrate") migrateLocal(site);
  else if (command === "reset") resetLocal(site);
  else if (command === "api") {
    migrateLocal(site);
    startBank(site, true).on("exit", (code) => process.exit(code ?? 0));
  } else throw new Error("Use migrate|reset|api [bank id]");
}
